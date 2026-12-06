(function (global) {
  'use strict';

  const FractalApp = (global.FractalApp = global.FractalApp || {});

  const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  float x = float((gl_VertexID & 1) << 2) - 1.0;
  float y = float((gl_VertexID & 2) << 1) - 1.0;
  v_uv = vec2(x, y) * 0.5 + 0.5;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

  const GLSL_COMPLEX_LIB = `
vec2 cmul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

vec2 cdiv(vec2 a, vec2 b) {
  float d = dot(b, b);
  if (d < 1e-30) return vec2(0.0);
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d;
}

vec2 cinv(vec2 a) {
  float d = dot(a, a);
  if (d < 1e-30) return vec2(0.0);
  return vec2(a.x, -a.y) / d;
}

vec2 cconj(vec2 a) {
  return vec2(a.x, -a.y);
}

vec2 cabs_comp(vec2 a) {
  return vec2(abs(a.x), abs(a.y));
}

vec2 cmag(vec2 a) {
  return vec2(length(a), 0.0);
}

vec2 carg(vec2 a) {
  return vec2(atan(a.y, a.x), 0.0);
}

vec2 cexp(vec2 a) {
  float ex = exp(clamp(a.x, -80.0, 80.0));
  return vec2(ex * cos(a.y), ex * sin(a.y));
}

vec2 clog(vec2 a) {
  float r = max(length(a), 1e-30);
  return vec2(log(r), atan(a.y, a.x));
}

vec2 cpow(vec2 a, vec2 b) {
  if (dot(a, a) == 0.0) {
    return (b.x == 0.0 && b.y == 0.0) ? vec2(1.0, 0.0) : vec2(0.0);
  }
  if (b.y == 0.0) {
    if (b.x == 0.0) return vec2(1.0, 0.0);
    if (b.x == 1.0) return a;
    if (b.x == 2.0) return cmul(a, a);
    if (b.x == 3.0) return cmul(cmul(a, a), a);
    if (b.x == 4.0) {
      vec2 s = cmul(a, a);
      return cmul(s, s);
    }
  }
  return cexp(cmul(b, clog(a)));
}

vec2 csin(vec2 a) {
  float cy = clamp(a.y, -40.0, 40.0);
  return vec2(sin(a.x) * cosh(cy), cos(a.x) * sinh(cy));
}

vec2 ccos(vec2 a) {
  float cy = clamp(a.y, -40.0, 40.0);
  return vec2(cos(a.x) * cosh(cy), -sin(a.x) * sinh(cy));
}

vec2 ctan(vec2 a) {
  return cdiv(csin(a), ccos(a));
}

vec2 csinh(vec2 a) {
  float cx = clamp(a.x, -40.0, 40.0);
  return vec2(sinh(cx) * cos(a.y), cosh(cx) * sin(a.y));
}

vec2 ccosh(vec2 a) {
  float cx = clamp(a.x, -40.0, 40.0);
  return vec2(cosh(cx) * cos(a.y), sinh(cx) * sin(a.y));
}

vec2 ctanh(vec2 a) {
  return cdiv(csinh(a), ccosh(a));
}

vec2 csqrt(vec2 a) {
  float r = length(a);
  if (r == 0.0) return vec2(0.0);
  float t = sqrt(0.5 * (r + abs(a.x)));
  if (a.x >= 0.0) return vec2(t, a.y / (2.0 * t));
  return vec2(abs(a.y) / (2.0 * t), a.y >= 0.0 ? t : -t);
}
`;

  const GLSL_SCOMPLEX_LIB = `
struct SComplex {
  vec2 m;
  int e;
};

SComplex scNorm(vec2 m, int e) {
  float ax = abs(m.x);
  float ay = abs(m.y);
  float amax = max(ax, ay);
  if (amax == 0.0) {
    return SComplex(vec2(0.0), 0);
  }
  int subShift = 0;
  if (amax < 1.17549435e-38) {
    m *= 16777216.0;
    amax *= 16777216.0;
    subShift = -24;
  }
  int bits = floatBitsToInt(amax);
  int rawExp = (bits >> 23) & 0xFF;
  if (rawExp == 255) {
    return SComplex(vec2(0.0), 1000000);
  }
  int expShift = rawExp - 126;
  int s1 = expShift >> 1;
  int s2 = expShift - s1;
  float f1 = intBitsToFloat((127 - s1) << 23);
  float f2 = intBitsToFloat((127 - s2) << 23);
  vec2 mn = (m * f1) * f2;
  return SComplex(mn, e + expShift + subShift);
}

vec2 scToVec2(SComplex a) {
  if (dot(a.m, a.m) == 0.0 || a.e < -149) {
    return vec2(0.0);
  }
  if (a.e > 127) {
    return a.m * intBitsToFloat(0x7F000000);
  }
  if (a.e < -126) {
    float f = intBitsToFloat((127 + a.e + 24) << 23);
    return (a.m * f) * (1.0 / 16777216.0);
  }
  float f = intBitsToFloat((127 + a.e) << 23);
  return a.m * f;
}

SComplex scAdd(SComplex a, SComplex b) {
  if (dot(a.m, a.m) == 0.0) return b;
  if (dot(b.m, b.m) == 0.0) return a;
  if (a.e < b.e) {
    SComplex tmp = a;
    a = b;
    b = tmp;
  }
  int diff = a.e - b.e;
  if (diff > 30) return a;
  float scale = intBitsToFloat((127 - diff) << 23);
  return scNorm(a.m + b.m * scale, a.e);
}

SComplex scSub(SComplex a, SComplex b) {
  if (dot(b.m, b.m) == 0.0) return a;
  if (dot(a.m, a.m) == 0.0) return SComplex(-b.m, b.e);
  return scAdd(a, SComplex(-b.m, b.e));
}

SComplex scMul(SComplex a, SComplex b) {
  if (dot(a.m, a.m) == 0.0 || dot(b.m, b.m) == 0.0) {
    return SComplex(vec2(0.0), 0);
  }
  vec2 prod = vec2(a.m.x * b.m.x - a.m.y * b.m.y, a.m.x * b.m.y + a.m.y * b.m.x);
  return scNorm(prod, a.e + b.e);
}

SComplex scMulVec2(SComplex a, vec2 v) {
  if (dot(a.m, a.m) == 0.0 || dot(v, v) == 0.0) {
    return SComplex(vec2(0.0), 0);
  }
  vec2 prod = vec2(a.m.x * v.x - a.m.y * v.y, a.m.x * v.y + a.m.y * v.x);
  return scNorm(prod, a.e);
}

SComplex scRealDiffAbs(float x, float dm, int de) {
  if (dm == 0.0) return SComplex(vec2(0.0), 0);
  if (x == 0.0) return scNorm(vec2(abs(dm), 0.0), de);
  SComplex xs = scNorm(vec2(x, 0.0), 0);
  SComplex ds = scNorm(vec2(dm, 0.0), de);
  SComplex sum = scAdd(xs, ds);
  if (x > 0.0) {
    if (sum.m.x >= 0.0) return ds;
    return scSub(scNorm(vec2(-2.0 * x, 0.0), 0), ds);
  }
  if (sum.m.x <= 0.0) return SComplex(vec2(-ds.m.x, 0.0), ds.e);
  return scAdd(scNorm(vec2(2.0 * x, 0.0), 0), ds);
}

SComplex scDiffAbs(vec2 X, SComplex dz) {
  SComplex rx = scRealDiffAbs(X.x, dz.m.x, dz.e);
  SComplex ry = scRealDiffAbs(X.y, dz.m.y, dz.e);
  return scAdd(rx, SComplex(vec2(0.0, ry.m.x), ry.e));
}
`;

  const GLSL_WARP_TRAP_COLOR = `
vec2 applyWarp(vec2 p, int mode, float param) {
  if (mode == 1) {
    // Log-Polar Infinite Strip
    float r = max(length(p), 1e-6);
    float theta = atan(p.y, p.x);
    float k = abs(param) > 0.01 ? param : 1.0;
    return vec2(log(r) * k, theta);
  }
  if (mode == 2) {
    // Mobius Inversion (k / z)
    float d = max(dot(p, p), 1e-6);
    float k = abs(param) > 0.01 ? param : 1.0;
    return vec2(p.x, -p.y) * (k / d);
  }
  if (mode == 3) {
    // N-Fold Kaleidoscope
    float n = max(floor(abs(param) + 0.5), 2.0);
    float r = length(p);
    float a = atan(p.y, p.x);
    float sector = 6.28318530718 / n;
    a = mod(a, sector);
    if (a > 0.5 * sector) a = sector - a;
    return r * vec2(cos(a), sin(a));
  }
  if (mode == 4) {
    // Droste Spiral (seamless branch cut)
    float r = max(length(p), 1e-6);
    float theta = atan(p.y, p.x);
    float branches = max(floor(abs(param) + 0.5), 1.0);
    float period = 1.5;
    float slope = (branches * period) / 6.28318530718;
    float u = mod(log(r) + slope * theta, period) - 0.5 * period;
    return exp(u) * vec2(cos(theta), sin(theta));
  }
  return p;
}

float evalTrapDist(vec2 z, int trapType, float trapScale, float trapRotate) {
  float c = cos(trapRotate);
  float s = sin(trapRotate);
  vec2 tz = vec2(c * z.x - s * z.y, s * z.x + c * z.y) / max(trapScale, 1e-4);
  if (trapType == 1) {
    // Origin Ring
    return abs(length(tz) - 1.0);
  }
  if (trapType == 2) {
    // Pickover Cross
    return min(abs(tz.x), abs(tz.y));
  }
  if (trapType == 3) {
    // Golden Spiral
    float r = max(length(tz), 1e-6);
    float theta = atan(tz.y, tz.x);
    float b = 0.3063489625; // ln(phi) / (PI / 2)
    float phase = (log(r) / b - theta) / 6.28318530718;
    return abs(fract(phase) - 0.5) * r * 2.0;
  }
  if (trapType == 4) {
    // Rose Curve (3-petal)
    float r = length(tz);
    float theta = atan(tz.y, tz.x);
    return abs(r - abs(cos(3.0 * theta)));
  }
  if (trapType == 5) {
    // Cardioid
    float r = length(tz);
    float theta = atan(tz.y, tz.x);
    return abs(r - 0.5 * (1.0 - cos(theta)));
  }
  return 1e9;
}

vec3 samplePalette(float t) {
  return texture(u_paletteTex, vec2(fract(t * u_paletteScale + u_paletteOffset), 0.5)).rgb;
}

vec3 hsvToRgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
`;

  function buildStepCode(formulaId, customGlsl, fnName) {
    if (formulaId === 'custom') {
      const expr = customGlsl && customGlsl.trim() ? customGlsl : 'cmul(z, z) + c';
      return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  return ${expr};
}`;
    }
    switch (formulaId) {
      case 'burning_ship':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  vec2 a = abs(z);
  return vec2(a.x * a.x - a.y * a.y, 2.0 * a.x * a.y) + c;
}`;
      case 'tricorn':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  return vec2(z.x * z.x - z.y * z.y, -2.0 * z.x * z.y) + c;
}`;
      case 'multibrot3':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  float x2 = z.x * z.x;
  float y2 = z.y * z.y;
  return vec2(z.x * (x2 - 3.0 * y2), z.y * (3.0 * x2 - y2)) + c;
}`;
      case 'multibrot4':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  float x2 = z.x * z.x;
  float y2 = z.y * z.y;
  return vec2(x2 * x2 - 6.0 * x2 * y2 + y2 * y2, 4.0 * z.x * z.y * (x2 - y2)) + c;
}`;
      case 'celtic':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  return vec2(abs(z.x * z.x - z.y * z.y), 2.0 * z.x * z.y) + c;
}`;
      case 'buffalo':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  return vec2(abs(z.x * z.x - z.y * z.y), abs(2.0 * z.x * z.y)) + c;
}`;
      case 'phoenix':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  return vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c + u_param * prevZ;
}`;
      case 'newton':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  vec2 z2 = cmul(z, z);
  vec2 z3 = cmul(z2, z);
  return z - u_param * cdiv(z3 - vec2(1.0, 0.0), 3.0 * z2);
}`;
      case 'nova':
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  vec2 z2 = cmul(z, z);
  vec2 z3 = cmul(z2, z);
  return z - cdiv(z3 - vec2(1.0, 0.0), 3.0 * z2) + c;
}`;
      case 'mandelbrot':
      default:
        return `vec2 ${fnName}(vec2 z, vec2 c, vec2 prevZ) {
  return vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
}`;
    }
  }

  function buildPerturbStepCode(formulaId) {
    switch (formulaId) {
      case 'burning_ship':
        return `
      SComplex w = scAdd(scMulVec2(dz, 2.0 * X), scMul(dz, dz));
      SComplex dAbsX = scRealDiffAbs(X.x, dz.m.x, dz.e);
      SComplex dAbsY = scRealDiffAbs(X.y, dz.m.y, dz.e);
      SComplex imPart = scAdd(
        scAdd(scMulVec2(dAbsY, 2.0 * abs(X.x)), scMulVec2(dAbsX, 2.0 * abs(X.y))),
        scMulVec2(scMul(dAbsX, dAbsY), 2.0)
      );
      SComplex reOnly = scNorm(vec2(w.m.x, 0.0), w.e);
      SComplex imOnly = scNorm(vec2(0.0, imPart.m.x), imPart.e);
      dz = scAdd(scAdd(reOnly, imOnly), dc);`;
      case 'tricorn':
        return `
      SComplex w = scAdd(scMulVec2(dz, 2.0 * X), scMul(dz, dz));
      dz = scAdd(SComplex(vec2(w.m.x, -w.m.y), w.e), dc);`;
      case 'multibrot3':
        return `
      vec2 X2 = cmul(X, X);
      SComplex dz2 = scMul(dz, dz);
      SComplex inner = scAdd(scMulVec2(dz, 3.0 * X), dz2);
      dz = scAdd(scAdd(scMulVec2(dz, 3.0 * X2), scMul(dz, inner)), dc);`;
      case 'multibrot4':
        return `
      vec2 X2 = cmul(X, X);
      vec2 X3 = cmul(X2, X);
      SComplex dz2 = scMul(dz, dz);
      SComplex dz3 = scMul(dz2, dz);
      SComplex dz4 = scMul(dz2, dz2);
      dz = scAdd(scAdd(scMulVec2(dz, 4.0 * X3), scMulVec2(dz2, 6.0 * X2)), scAdd(scMulVec2(dz3, 4.0 * X), dz4));
      dz = scAdd(dz, dc);`;
      case 'celtic':
        return `
      vec2 W = cmul(X, X);
      SComplex dw = scAdd(scMulVec2(dz, 2.0 * X), scMul(dz, dz));
      SComplex dAbsR = scRealDiffAbs(W.x, dw.m.x, dw.e);
      SComplex imOnly = scNorm(vec2(0.0, dw.m.y), dw.e);
      dz = scAdd(scAdd(dAbsR, imOnly), dc);`;
      case 'buffalo':
        return `
      vec2 W = cmul(X, X);
      SComplex dw = scAdd(scMulVec2(dz, 2.0 * X), scMul(dz, dz));
      dz = scAdd(scDiffAbs(W, dw), dc);`;
      case 'mandelbrot':
      default:
        return `
      dz = scAdd(scAdd(scMulVec2(dz, 2.0 * X), scMul(dz, dz)), dc);`;
    }
  }

  function getDegreeForFormula(formulaId) {
    if (formulaId === 'multibrot3') return 3.0;
    if (formulaId === 'multibrot4') return 4.0;
    return 2.0;
  }

  function buildFragmentShader(opts) {
    const formulaId = opts.formulaId || 'mandelbrot';
    const morphFormulaId = opts.morphFormulaId || 'mandelbrot';
    const customGlslA = opts.customGlslA || '';
    const customGlslB = opts.customGlslB || '';
    const usePerturbation = Boolean(opts.usePerturbation);
    const morphActive = Boolean(opts.morphActive);

    const isNewton = formulaId === 'newton' && !morphActive;
    const isNova = formulaId === 'nova' && !morphActive;
    const isHolomorphicPoly =
      !morphActive &&
      (formulaId === 'mandelbrot' ||
        formulaId === 'multibrot3' ||
        formulaId === 'multibrot4');
    const degree = getDegreeForFormula(formulaId);

    const stepCodeA = buildStepCode(formulaId, customGlslA, 'stepA');
    const stepCodeB = morphActive
      ? buildStepCode(morphFormulaId, customGlslB, 'stepB')
      : '';

    const derivCode =
      isHolomorphicPoly && formulaId === 'multibrot3'
        ? `dZ = 3.0 * cmul(cmul(Z, Z), dZ) + (u_isJulia == 1 ? vec2(0.0) : vec2(1.0, 0.0));`
        : isHolomorphicPoly && formulaId === 'multibrot4'
        ? `dZ = 4.0 * cmul(cmul(cmul(Z, Z), Z), dZ) + (u_isJulia == 1 ? vec2(0.0) : vec2(1.0, 0.0));`
        : formulaId === 'mandelbrot' ||
          formulaId === 'burning_ship' ||
          formulaId === 'tricorn' ||
          formulaId === 'celtic' ||
          formulaId === 'buffalo' ||
          formulaId === 'phoenix'
        ? `dZ = 2.0 * cmul(Z, dZ) + (u_isJulia == 1 ? vec2(0.0) : vec2(1.0, 0.0));`
        : `
      if (u_colorMode == 1 || u_colorMode == 3) {
        float eps = 1e-4 * max(length(Z), 1.0);
        vec2 f1 = stepFormula(Z + vec2(eps, 0.0), C, prevZ);
        vec2 f0 = nextZ;
        vec2 df = (f1 - f0) / eps;
        dZ = cmul(df, dZ) + (u_isJulia == 1 ? vec2(0.0) : vec2(1.0, 0.0));
      }`;

    const lyapStepCode =
      formulaId === 'multibrot3'
        ? `float derivMag = 3.0 * dot(Z, Z);`
        : formulaId === 'multibrot4'
        ? `float derivMag = 4.0 * pow(length(Z), 3.0);`
        : formulaId === 'mandelbrot' ||
          formulaId === 'burning_ship' ||
          formulaId === 'tricorn' ||
          formulaId === 'celtic' ||
          formulaId === 'buffalo' ||
          formulaId === 'phoenix'
        ? `float derivMag = 2.0 * length(Z);`
        : `
        float epsL = 1e-4 * max(length(Z), 1.0);
        vec2 dfL = (stepFormula(Z + vec2(epsL, 0.0), C, prevZ) - nextZ) / epsL;
        float derivMag = length(dfL);`;

    const perturbStep = usePerturbation ? buildPerturbStepCode(formulaId) : '';

    return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

out vec4 fragColor;

uniform vec2 u_resolution;
uniform vec2 u_center;
uniform vec2 u_refOffsetM;
uniform int u_refOffsetE;
uniform float u_scaleM;
uniform int u_scaleE;
uniform float u_scaleFloat;
uniform float u_rotation;
uniform int u_maxIter;
uniform float u_bailout;
uniform int u_isJulia;
uniform vec2 u_juliaC;
uniform float u_param;
uniform float u_time;
uniform float u_morphAlpha;

uniform sampler2D u_paletteTex;
uniform sampler2D u_refTex;
uniform int u_refLen;

uniform int u_colorMode;
uniform float u_paletteOffset;
uniform float u_paletteScale;
uniform float u_stripeAmt;

uniform int u_warpMode;
uniform float u_warpParam;

uniform int u_trapType;
uniform float u_trapScale;
uniform float u_trapRotate;
uniform float u_trapBlend;

uniform float u_lightStrength;
uniform float u_lightAzimuth;
uniform float u_lightElevation;
uniform float u_lightGloss;
uniform float u_lightRelief;

${GLSL_COMPLEX_LIB}
${GLSL_SCOMPLEX_LIB}
${GLSL_WARP_TRAP_COLOR}

${stepCodeA}
${stepCodeB}

vec2 stepFormula(vec2 z, vec2 c, vec2 prevZ) {
${
  morphActive
    ? `  vec2 a = stepA(z, c, prevZ);
  vec2 b = stepB(z, c, prevZ);
  return mix(a, b, u_morphAlpha);`
    : `  return stepA(z, c, prevZ);`
}
}

vec2 fetchRef(int idx) {
  return texelFetch(u_refTex, ivec2(idx & 1023, idx >> 10), 0).xy;
}

void main() {
  float minRes = max(min(u_resolution.x, u_resolution.y), 1.0);
  vec2 normP = (gl_FragCoord.xy - 0.5 * u_resolution) / (0.5 * minRes);

  if (u_rotation != 0.0) {
    float cr = cos(u_rotation);
    float sr = sin(u_rotation);
    normP = vec2(cr * normP.x - sr * normP.y, sr * normP.x + cr * normP.y);
  }

  vec2 warpedP = applyWarp(normP, u_warpMode, u_warpParam);

  float bailoutVal = max(u_bailout, 2.0);
  float bailout2 = bailoutVal * bailoutVal;

  vec2 Z = vec2(0.0);
  vec2 prevZ = vec2(0.0);
  vec2 C = u_center + warpedP * u_scaleFloat;
  vec2 dZ = (u_isJulia == 1 || ${isNewton ? 'true' : 'false'}) ? vec2(1.0, 0.0) : vec2(0.0, 0.0);
  float logDzScale = 0.0;

  bool escaped = false;
  int escapedIter = 0;
  float prevZ2 = 0.0;
  float Z2 = 0.0;

  // Newton root convergence state
  int newtonRoot = -1;
  float newtonPrevDist = 1.0;
  float newtonCurDist = 1.0;

  // Stripe Average state
  float stripeSum = 0.0;
  float stripeAvg = 0.0;
  float prevStripeAvg = 0.0;

  // Brent cycle detection state (periods 1..64)
  vec2 brentZ = vec2(0.0);
  int brentPower = 1;
  int brentLam = 1;
  int detectedPeriod = 0;

  // Lyapunov state
  float lyapSum = 0.0;
  int lyapCount = 0;

  // Orbit Trap state
  float minTrapDist = 1e9;

${
  usePerturbation
    ? `
  SComplex pixelOffset = scNorm(warpedP * u_scaleM, u_scaleE);
  SComplex refDelta = scNorm(u_refOffsetM, u_refOffsetE);
  SComplex fullOffset = scAdd(pixelOffset, refDelta);
  SComplex dz = (u_isJulia == 1) ? fullOffset : SComplex(vec2(0.0), 0);
  SComplex dc = (u_isJulia == 1) ? SComplex(vec2(0.0), 0) : fullOffset;
  int refIter = 0;
  bool directFallback = (u_refLen < 2);
  if (directFallback) {
    if (u_isJulia == 1) {
      Z = C;
      C = u_juliaC;
    } else {
      Z = vec2(0.0);
    }
  }

  for (int iter = 0; iter < u_maxIter; iter++) {
    vec2 X = vec2(0.0);
    if (!directFallback && refIter < u_refLen) {
      X = fetchRef(refIter);
      vec2 dzf = scToVec2(dz);
      Z = X + dzf;
      Z2 = dot(Z, Z);

      if (Z2 > bailout2) {
        escaped = true;
        escapedIter = iter;
        break;
      }

      if (u_isJulia == 0) {
        if ((dz.e > -60 && Z2 < dot(dzf, dzf)) || refIter >= u_refLen - 1) {
          dz = scNorm(Z, 0);
          refIter = 0;
          X = fetchRef(0);
        }
      } else if (refIter >= u_refLen - 1) {
        directFallback = true;
        C = u_juliaC;
      }
    } else {
      Z2 = dot(Z, Z);
      if (Z2 > bailout2) {
        escaped = true;
        escapedIter = iter;
        break;
      }
    }

    // Stripe average
    if (u_colorMode == 0 && u_stripeAmt > 0.001 && iter > 0) {
      prevStripeAvg = stripeAvg;
      float s = 0.5 + 0.5 * sin(3.0 * atan(Z.y, Z.x));
      stripeSum += s;
      stripeAvg = stripeSum / float(iter);
    }

    // Orbit trap
    if (u_trapType != 0 && iter > 0) {
      minTrapDist = min(minTrapDist, evalTrapDist(Z, u_trapType, u_trapScale, u_trapRotate));
    }

    // Brent cycle detection (Interior Periodicity X-Ray)
    if (u_colorMode == 2 && detectedPeriod == 0) {
      if (iter == 0) {
        brentZ = Z;
      } else {
        vec2 bdiff = Z - brentZ;
        if (dot(bdiff, bdiff) < 1e-10) {
          detectedPeriod = brentLam;
        } else {
          if (brentPower == brentLam) {
            brentZ = Z;
            if (brentPower < 64) brentPower <<= 1;
            brentLam = 0;
          }
          brentLam++;
        }
      }
    }

    // Lyapunov accumulation
    if (u_colorMode == 3 && iter > 0) {
      ${lyapStepCode}
      lyapSum += log(max(derivMag, 1e-6));
      lyapCount++;
    }

    // Track derivative dZ
    if (u_colorMode == 1 || u_lightStrength > 0.001) {
      ${derivCode}
      float dz2Mag = dot(dZ, dZ);
      if (dz2Mag > 1e24) {
        dZ *= 1e-12;
        logDzScale += 27.6310211159; // 12 * ln(10)
      }
    }

    prevZ2 = Z2;
    prevZ = Z;
    if (!directFallback) {
      ${perturbStep}
      refIter++;
    } else {
      Z = stepFormula(Z, C, prevZ);
    }
  }
`
    : `
  if (${isNewton ? 'true' : 'false'}) {
    Z = C;
  } else if (u_isJulia == 1) {
    Z = C;
    C = u_juliaC;
  } else if (${isNova ? 'true' : 'false'}) {
    Z = vec2(1.0, 0.0);
  } else {
    Z = vec2(0.0);
  }

  for (int iter = 0; iter < u_maxIter; iter++) {
    Z2 = dot(Z, Z);

    if (${isNewton ? 'true' : 'false'}) {
      vec2 r0 = vec2(1.0, 0.0);
      vec2 r1 = vec2(-0.5, 0.86602540378);
      vec2 r2 = vec2(-0.5, -0.86602540378);
      float d0 = dot(Z - r0, Z - r0);
      float d1 = dot(Z - r1, Z - r1);
      float d2 = dot(Z - r2, Z - r2);
      float minD = min(d0, min(d1, d2));
      newtonCurDist = sqrt(minD);
      if (minD < 1e-10) {
        escaped = true;
        escapedIter = iter;
        newtonRoot = (d0 <= d1 && d0 <= d2) ? 0 : (d1 <= d2 ? 1 : 2);
        break;
      }
      newtonPrevDist = max(newtonCurDist, 1e-12);
    } else {
      if (Z2 > bailout2 || Z2 != Z2) {
        escaped = true;
        escapedIter = iter;
        break;
      }
    }

    if (u_colorMode == 0 && u_stripeAmt > 0.001 && iter > 0) {
      prevStripeAvg = stripeAvg;
      float s = 0.5 + 0.5 * sin(3.0 * atan(Z.y, Z.x));
      stripeSum += s;
      stripeAvg = stripeSum / float(iter);
    }

    if (u_trapType != 0 && iter > 0) {
      minTrapDist = min(minTrapDist, evalTrapDist(Z, u_trapType, u_trapScale, u_trapRotate));
    }

    if (u_colorMode == 2 && detectedPeriod == 0) {
      if (iter == 0) {
        brentZ = Z;
      } else {
        vec2 bdiff = Z - brentZ;
        if (dot(bdiff, bdiff) < 1e-10) {
          detectedPeriod = brentLam;
        } else {
          if (brentPower == brentLam) {
            brentZ = Z;
            if (brentPower < 64) brentPower <<= 1;
            brentLam = 0;
          }
          brentLam++;
        }
      }
    }

    vec2 nextZ = stepFormula(Z, C, prevZ);

    if (u_colorMode == 3 && iter > 0) {
      ${lyapStepCode}
      lyapSum += log(max(derivMag, 1e-6));
      lyapCount++;
    }

    if (u_colorMode == 1 || u_lightStrength > 0.001) {
      ${derivCode}
      float dz2Mag = dot(dZ, dZ);
      if (dz2Mag > 1e24) {
        dZ *= 1e-12;
        logDzScale += 27.6310211159;
      }
    }

    prevZ2 = Z2;
    prevZ = Z;
    Z = nextZ;
  }
`
}

  // Compute smooth iteration / height value
  float smoothVal = float(u_maxIter);
  float smoothFrac = 0.0;
  if (escaped) {
    if (${isNewton ? 'true' : 'false'}) {
      float conv = clamp(log(1e-5 / newtonPrevDist) / min(log(newtonCurDist / newtonPrevDist), -1e-6), 0.0, 1.0);
      smoothFrac = conv;
      smoothVal = float(escapedIter) + conv;
    } else {
      float logZn = 0.5 * log(max(Z2, 1.0001));
      float nu = log(max(logZn / log(bailoutVal), 1e-6)) / log(${degree.toFixed(1)});
      smoothFrac = clamp(1.0 - nu, 0.0, 1.0);
      smoothVal = max(0.0, float(escapedIter) + 1.0 - nu);
    }
  }

  vec3 col = vec3(0.0);

  if (u_colorMode == 4) {
    // Domain Coloring: argument hue + logarithmic modulus contours
    float magZ = max(length(Z), 1e-12);
    float argZ = atan(Z.y, Z.x);
    float hue = fract(argZ / 6.28318530718 + 1.0);
    float logR = log(magZ) / 0.69314718056;
    float ring = abs(fract(logR) - 0.5) * 2.0;
    float spoke = abs(fract(hue * 12.0) - 0.5) * 2.0;
    float contour = smoothstep(0.0, 0.14, ring) * (0.78 + 0.22 * smoothstep(0.0, 0.14, spoke));
    float val = 0.35 + 0.65 * (1.0 - exp(-0.45 * abs(logR + 4.0)));
    vec3 palHue = mix(hsvToRgb(vec3(hue, 0.85, 0.95)), samplePalette(hue), 0.35);
    col = palHue * contour * val;
  } else if (u_colorMode == 2) {
    // Interior Periodicity X-Ray
    if (escaped) {
      float t = smoothVal * 0.025;
      col = samplePalette(t) * 0.65;
    } else if (detectedPeriod > 0) {
      float pt = fract(float(detectedPeriod) * 0.16180339887 + 0.08);
      float modShade = 0.65 + 0.35 * cos(length(Z) * 3.14159);
      col = samplePalette(pt) * modShade;
    } else {
      col = vec3(0.04, 0.05, 0.08) + 0.08 * samplePalette(length(Z) * 0.25);
    }
  } else if (u_colorMode == 3) {
    // Lyapunov Chaos Field
    float lyap = lyapCount > 0 ? (lyapSum / float(lyapCount)) : 0.0;
    float lt = 0.5 + 0.5 * tanh(lyap * 0.75);
    col = samplePalette(lt);
    if (!escaped) {
      col *= 0.85;
    }
  } else if (u_colorMode == 1) {
    // Distance Estimation Glow
    if (escaped) {
      float zMag = max(sqrt(Z2), 1.0001);
      float logNum = log(max(0.5 * zMag * log(zMag), 1e-30));
      float logDen = log(max(length(dZ), 1e-30)) + logDzScale;
      float logPxSize = float(u_scaleE) * 0.69314718056 + log(max(u_scaleM, 1e-30)) - log(0.5 * minRes);
      float pxDist = exp(clamp(logNum - logDen - logPxSize, -30.0, 30.0));
      float glow = exp(-pxDist * 0.45);
      float edge = clamp(pxDist / (pxDist + 1.5), 0.0, 1.0);
      vec3 pal = samplePalette(smoothVal * 0.02 + 0.1 * log(max(pxDist, 1e-4)));
      col = mix(pal * (0.35 + 0.65 * edge), vec3(1.0) * (0.6 + 0.4 * pal), glow * 0.85);
    } else {
      col = vec3(0.02, 0.025, 0.04);
    }
  } else {
    // Mode 0: Smooth Escape (+ Newton root coloring when Newton)
    if (${isNewton ? 'true' : 'false'}) {
      if (newtonRoot >= 0) {
        float baseRoot = float(newtonRoot) / 3.0;
        float shade = 1.0 / (1.0 + 0.06 * smoothVal);
        vec3 rootCol = samplePalette(baseRoot + smoothVal * 0.015);
        col = rootCol * (0.35 + 0.65 * shade);
      } else {
        col = vec3(0.02, 0.02, 0.03);
      }
    } else if (escaped) {
      float t = smoothVal * 0.025;
      if (u_stripeAmt > 0.001) {
        float sVal = mix(prevStripeAvg, stripeAvg, smoothFrac);
        t += u_stripeAmt * (sVal - 0.5) * 0.45;
      }
      col = samplePalette(t);
      if (u_stripeAmt > 0.001) {
        float sVal = mix(prevStripeAvg, stripeAvg, smoothFrac);
        col *= mix(1.0, 0.55 + 0.9 * sVal, u_stripeAmt);
      }
    } else {
      col = vec3(0.0);
    }
  }

  // Geometric Orbit Traps
  if (u_trapType != 0 && u_trapBlend > 0.001) {
    float trapGlow = exp(-minTrapDist * 4.0);
    vec3 trapCol = samplePalette(minTrapDist * 0.65 + 0.25) * (0.35 + 0.9 * trapGlow);
    col = mix(col, trapCol, clamp(u_trapBlend, 0.0, 1.0) * (0.25 + 0.75 * trapGlow));
  }

  // 3D Normal-Map Relief & Virtual Sun Relighting
  if (u_lightStrength > 0.001) {
    vec3 normal = vec3(0.0, 0.0, 1.0);
    bool applyRelief = escaped || u_colorMode == 3 || u_colorMode == 4;
    if (applyRelief) {
${
  isHolomorphicPoly
    ? `
      vec2 u = cdiv(Z, dZ);
      float uLen = length(u);
      vec2 n2 = uLen > 1e-12 ? (u / uLen) : vec2(0.0);
      normal = normalize(vec3(n2 * u_lightRelief, 1.0));
`
    : `
      float hx = clamp(dFdx(smoothVal), -10.0, 10.0);
      float hy = clamp(dFdy(smoothVal), -10.0, 10.0);
      normal = normalize(vec3(-hx * u_lightRelief * 1.5, -hy * u_lightRelief * 1.5, 1.0));
`
}
      float ce = cos(u_lightElevation);
      vec3 lightDir = normalize(vec3(cos(u_lightAzimuth) * ce, sin(u_lightAzimuth) * ce, sin(u_lightElevation)));
      float diff = max(dot(normal, lightDir), 0.0);
      vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
      float shininess = mix(8.0, 128.0, clamp(u_lightGloss, 0.0, 1.0));
      float spec = pow(max(dot(normal, halfVec), 0.0), shininess);
      vec3 lit = col * (0.35 + 0.85 * diff) + vec3(1.0) * spec * clamp(u_lightGloss, 0.0, 1.0) * 0.65;
      col = mix(col, lit, clamp(u_lightStrength, 0.0, 1.0));
    }
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
  }

  // ---------------------------------------------------------------------------
  // Helper utilities
  // ---------------------------------------------------------------------------
  function splitFloatExp(val) {
    if (!Number.isFinite(val) || val === 0) return [0, 0];
    const sign = val < 0 ? -1 : 1;
    const abs = Math.abs(val);
    const e = Math.floor(Math.log2(abs)) + 1;
    const half = Math.trunc(e / 2);
    const m = abs * Math.pow(2, -half) * Math.pow(2, -(e - half)) * sign;
    return [m, e];
  }

  function extractPair(val, defX, defY, flatX, flatY) {
    if (Array.isArray(val) && val.length >= 2) {
      return [Number(val[0]) || 0, Number(val[1]) || 0];
    }
    if (val && typeof val === 'object') {
      if ('re' in val || 'im' in val) {
        return [Number(val.re) || 0, Number(val.im) || 0];
      }
      if ('x' in val || 'y' in val) {
        return [Number(val.x) || 0, Number(val.y) || 0];
      }
    }
    if (flatX !== undefined || flatY !== undefined) {
      return [
        flatX !== undefined ? Number(flatX) || 0 : defX,
        flatY !== undefined ? Number(flatY) || 0 : defY,
      ];
    }
    return [defX, defY];
  }

  function createDefaultPalette() {
    const data = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      const t = i / 256;
      const r = 0.5 + 0.5 * Math.cos(6.2831853 * (t + 0.0));
      const g = 0.5 + 0.5 * Math.cos(6.2831853 * (t + 0.33));
      const b = 0.5 + 0.5 * Math.cos(6.2831853 * (t + 0.67));
      data[i * 4 + 0] = Math.round(r * 255);
      data[i * 4 + 1] = Math.round(g * 255);
      data[i * 4 + 2] = Math.round(b * 255);
      data[i * 4 + 3] = 255;
    }
    return data;
  }

  const UNIFORM_NAMES = [
    'u_resolution',
    'u_center',
    'u_refOffsetM',
    'u_refOffsetE',
    'u_scaleM',
    'u_scaleE',
    'u_scaleFloat',
    'u_rotation',
    'u_maxIter',
    'u_bailout',
    'u_isJulia',
    'u_juliaC',
    'u_param',
    'u_time',
    'u_morphAlpha',
    'u_paletteTex',
    'u_refTex',
    'u_refLen',
    'u_colorMode',
    'u_paletteOffset',
    'u_paletteScale',
    'u_stripeAmt',
    'u_warpMode',
    'u_warpParam',
    'u_trapType',
    'u_trapScale',
    'u_trapRotate',
    'u_trapBlend',
    'u_lightStrength',
    'u_lightAzimuth',
    'u_lightElevation',
    'u_lightGloss',
    'u_lightRelief',
  ];

  // ---------------------------------------------------------------------------
  // FractalRenderer Class
  // ---------------------------------------------------------------------------
  class FractalRenderer {
    constructor(canvas) {
      if (!canvas) {
        throw new Error('FractalRenderer requires a valid canvas element');
      }
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', {
        antialias: false,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      if (!gl) {
        throw new Error('WebGL2 is not supported in this browser/context');
      }
      this.gl = gl;
      this.programCache = new Map();
      this.vao = gl.createVertexArray();
      this.paletteTex = gl.createTexture();
      this.refTex = gl.createTexture();
      this.refTexHeight = 1;
      this.refLen = 0;
      this._sampleFbo = null;
      this._sampleTex = null;
      this._sampleSize = 0;
      this._lastState = null;

      this.setPaletteTexture(createDefaultPalette());
      this.setReferenceOrbit(new Float32Array([0, 0]), 1);
    }

    _compileShader(type, source) {
      const gl = this.gl;
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
        gl.deleteShader(shader);
        const label = type === gl.VERTEX_SHADER ? 'Vertex' : 'Fragment';
        throw new Error(label + ' shader compilation failed: ' + info);
      }
      return shader;
    }

    _resolveShaderOpts(stateObj) {
      const formulaId = (stateObj && stateObj.formulaId) || 'mandelbrot';
      const morphFormulaId = (stateObj && stateObj.morphFormulaId) || 'mandelbrot';
      const morphAlpha =
        stateObj && typeof stateObj.morphAlpha === 'number'
          ? stateObj.morphAlpha
          : 0;
      const morphActive = morphAlpha > 0.0001;

      const formulasApi = FractalApp.Formulas;
      const preset = formulasApi ? formulasApi.getPreset(formulaId) : null;
      const canPerturb = preset ? Boolean(preset.perturbation) : formulaId === 'mandelbrot';
      const wantPerturb = Boolean(
        stateObj && (stateObj.usePerturbation || stateObj.perturbation)
      );
      const usePerturbation = Boolean(wantPerturb && canPerturb && !morphActive);

      let customGlslA = '';
      if (formulaId === 'custom') {
        if (stateObj && stateObj.customGlsl) {
          customGlslA = stateObj.customGlsl;
        } else if (formulasApi) {
          const res = formulasApi.compileFormula(
            (stateObj && stateObj.customExpr) || 'z^2 + c'
          );
          if (!res.ok) {
            throw new Error('Custom formula compile error: ' + res.error);
          }
          customGlslA = res.glsl;
        } else {
          customGlslA = 'cmul(z, z) + c';
        }
      }

      let customGlslB = '';
      if (morphActive && morphFormulaId === 'custom') {
        if (stateObj && stateObj.morphCustomGlsl) {
          customGlslB = stateObj.morphCustomGlsl;
        } else if (formulasApi) {
          const res = formulasApi.compileFormula(
            (stateObj && stateObj.morphCustomExpr) || 'z^2 + c'
          );
          if (!res.ok) {
            throw new Error('Morph custom formula compile error: ' + res.error);
          }
          customGlslB = res.glsl;
        } else {
          customGlslB = 'cmul(z, z) + c';
        }
      }

      return {
        formulaId: formulaId,
        morphFormulaId: morphActive ? morphFormulaId : '',
        customGlslA: customGlslA,
        customGlslB: customGlslB,
        usePerturbation: usePerturbation,
        morphActive: morphActive,
      };
    }

    _getOrCreateProgram(opts) {
      const key = [
        opts.formulaId,
        opts.morphFormulaId,
        opts.customGlslA,
        opts.customGlslB,
        opts.usePerturbation ? '1' : '0',
        opts.morphActive ? '1' : '0',
      ].join('|');

      const cached = this.programCache.get(key);
      if (cached) return cached;

      const gl = this.gl;
      const vs = this._compileShader(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      let fs;
      try {
        const fsSrc = buildFragmentShader(opts);
        fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
      } catch (err) {
        gl.deleteShader(vs);
        throw err;
      }

      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);

      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const info = gl.getProgramInfoLog(program) || 'Unknown program link error';
        gl.deleteProgram(program);
        throw new Error('Shader program link failed: ' + info);
      }

      const err = gl.getError();
      if (err !== gl.NO_ERROR) {
        console.warn('WebGL error after program link:', err);
      }

      const uniforms = Object.create(null);
      for (let i = 0; i < UNIFORM_NAMES.length; i++) {
        const name = UNIFORM_NAMES[i];
        uniforms[name] = gl.getUniformLocation(program, name);
      }

      const entry = { key: key, program: program, uniforms: uniforms };
      this.programCache.set(key, entry);
      return entry;
    }

    testShaderCompile(opts) {
      try {
        const resolved = this._resolveShaderOpts(opts || {});
        const entry = this._getOrCreateProgram(resolved);
        return { ok: true, key: entry.key };
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        console.error('[FractalRenderer.testShaderCompile]', msg);
        return { ok: false, error: msg };
      }
    }

    setPaletteTexture(rgbaUint8Array) {
      if (!rgbaUint8Array || rgbaUint8Array.length < 4 || rgbaUint8Array.length % 4 !== 0) {
        throw new Error('setPaletteTexture requires an RGBA Uint8Array with length a multiple of 4');
      }
      const gl = this.gl;
      const width = rgbaUint8Array.length / 4;
      const data =
        rgbaUint8Array instanceof Uint8Array
          ? rgbaUint8Array
          : new Uint8Array(rgbaUint8Array);

      gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        width,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        data
      );
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    setReferenceOrbit(float32Array, length) {
      const gl = this.gl;
      const pairCount =
        typeof length === 'number' && length >= 0
          ? Math.floor(length)
          : float32Array
          ? Math.floor(float32Array.length / 2)
          : 0;
      this.refLen = pairCount;

      const texWidth = 1024;
      const texHeight = Math.max(1, Math.ceil((pairCount + 1) / texWidth));
      const neededFloats = texWidth * texHeight * 2;

      let uploadBuf;
      if (float32Array && float32Array.length === neededFloats) {
        uploadBuf = float32Array;
      } else {
        uploadBuf = new Float32Array(neededFloats);
        if (float32Array && pairCount > 0) {
          const copyLen = Math.min(pairCount * 2, float32Array.length, neededFloats);
          uploadBuf.set(float32Array.subarray(0, copyLen), 0);
        }
      }

      gl.bindTexture(gl.TEXTURE_2D, this.refTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RG32F,
        texWidth,
        texHeight,
        0,
        gl.RG,
        gl.FLOAT,
        uploadBuf
      );
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.refTexHeight = texHeight;
    }

    _drawInternal(stateObj, width, height, targetFbo) {
      const gl = this.gl;
      const s = stateObj || {};
      const opts = this._resolveShaderOpts(s);
      const entry = this._getOrCreateProgram(opts);
      const u = entry.uniforms;

      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo || null);
      gl.viewport(0, 0, width, height);
      gl.useProgram(entry.program);
      gl.bindVertexArray(this.vao);

      const [cx, cy] = extractPair(s.center, -0.5, 0.0, s.centerX, s.centerY);
      const [rx, ry] = extractPair(s.refOffset, 0.0, 0.0);
      const [jx, jy] = extractPair(s.juliaC, -0.7, 0.27015, s.juliaRe, s.juliaIm);

      let scaleM;
      let scaleE;
      let scale;
      if (
        s.scaleScaled &&
        typeof s.scaleScaled.mant === 'number' &&
        typeof s.scaleScaled.exp === 'number'
      ) {
        scaleM = s.scaleScaled.mant;
        scaleE = s.scaleScaled.exp | 0;
        scale =
          typeof s.scale === 'number' && s.scale > 0
            ? s.scale
            : scaleE < -1020
            ? 0
            : scaleM * Math.pow(2, scaleE);
      } else {
        const zoom = typeof s.zoom === 'number' && s.zoom > 0 ? s.zoom : 1.0;
        scale =
          typeof s.scale === 'number' && s.scale > 0 ? s.scale : 1.5 / zoom;
        [scaleM, scaleE] = splitFloatExp(scale);
      }

      let refOffMx = 0;
      let refOffMy = 0;
      let refOffE = 0;
      if (
        Array.isArray(s.refOffsetScaled) &&
        s.refOffsetScaled.length === 2 &&
        s.refOffsetScaled[0] &&
        s.refOffsetScaled[1]
      ) {
        const ox = s.refOffsetScaled[0];
        const oy = s.refOffsetScaled[1];
        const hasX = ox.mant !== 0 && Number.isFinite(ox.mant);
        const hasY = oy.mant !== 0 && Number.isFinite(oy.mant);
        if (hasX || hasY) {
          refOffE = hasX && hasY ? Math.max(ox.exp | 0, oy.exp | 0) : hasX ? ox.exp | 0 : oy.exp | 0;
          const dxE = (ox.exp | 0) - refOffE;
          const dyE = (oy.exp | 0) - refOffE;
          refOffMx = hasX && dxE > -64 ? ox.mant * Math.pow(2, dxE) : 0;
          refOffMy = hasY && dyE > -64 ? oy.mant * Math.pow(2, dyE) : 0;
        }
      } else {
        const refDist = Math.hypot(rx, ry);
        if (refDist > 0) {
          const [, e] = splitFloatExp(refDist);
          const half = Math.trunc(e / 2);
          const invScale = Math.pow(2, -half) * Math.pow(2, -(e - half));
          refOffMx = rx * invScale;
          refOffMy = ry * invScale;
          refOffE = e;
        }
      }

      const defaultParam =
        opts.formulaId === 'newton' ? 1.0 : opts.formulaId === 'phoenix' ? -0.5 : 0.0;
      const paramVal =
        s.param !== undefined ? Number(s.param) : s.p !== undefined ? Number(s.p) : defaultParam;
      const timeVal =
        s.time !== undefined ? Number(s.time) : s.t !== undefined ? Number(s.t) : 0.0;

      if (u.u_resolution) gl.uniform2f(u.u_resolution, width, height);
      if (u.u_center) gl.uniform2f(u.u_center, cx, cy);
      if (u.u_refOffsetM) gl.uniform2f(u.u_refOffsetM, refOffMx, refOffMy);
      if (u.u_refOffsetE) gl.uniform1i(u.u_refOffsetE, refOffE);
      if (u.u_scaleM) gl.uniform1f(u.u_scaleM, scaleM);
      if (u.u_scaleE) gl.uniform1i(u.u_scaleE, scaleE);
      if (u.u_scaleFloat) gl.uniform1f(u.u_scaleFloat, scale);
      if (u.u_rotation) gl.uniform1f(u.u_rotation, Number(s.rotation) || 0.0);
      if (u.u_maxIter) gl.uniform1i(u.u_maxIter, Math.max(1, Math.floor(Number(s.maxIter) || 256)));
      if (u.u_bailout) gl.uniform1f(u.u_bailout, Number(s.bailout) || 16.0);
      if (u.u_isJulia) gl.uniform1i(u.u_isJulia, s.isJulia || s.julia ? 1 : 0);
      if (u.u_juliaC) gl.uniform2f(u.u_juliaC, jx, jy);
      if (u.u_param) gl.uniform1f(u.u_param, Number.isFinite(paramVal) ? paramVal : 0.0);
      if (u.u_time) gl.uniform1f(u.u_time, Number.isFinite(timeVal) ? timeVal : 0.0);
      if (u.u_morphAlpha) gl.uniform1f(u.u_morphAlpha, Number(s.morphAlpha) || 0.0);

      if (u.u_colorMode) gl.uniform1i(u.u_colorMode, Math.floor(Number(s.colorMode) || 0));
      if (u.u_paletteOffset) {
        const po = s.paletteOffset !== undefined ? s.paletteOffset : s.colorOffset;
        gl.uniform1f(u.u_paletteOffset, Number(po) || 0.0);
      }
      if (u.u_paletteScale) {
        const ps =
          s.paletteScale !== undefined
            ? s.paletteScale
            : s.colorScale !== undefined
            ? s.colorScale
            : s.colorDensity;
        gl.uniform1f(u.u_paletteScale, ps !== undefined ? Number(ps) : 1.0);
      }
      if (u.u_stripeAmt) {
        const sa = s.stripeAmt !== undefined ? s.stripeAmt : s.stripeAmount;
        gl.uniform1f(u.u_stripeAmt, Number(sa) || 0.0);
      }

      if (u.u_warpMode) gl.uniform1i(u.u_warpMode, Math.floor(Number(s.warpMode) || 0));
      if (u.u_warpParam) {
        gl.uniform1f(
          u.u_warpParam,
          s.warpParam !== undefined ? Number(s.warpParam) : 1.0
        );
      }

      if (u.u_trapType) gl.uniform1i(u.u_trapType, Math.floor(Number(s.trapType) || 0));
      if (u.u_trapScale) {
        gl.uniform1f(
          u.u_trapScale,
          s.trapScale !== undefined ? Number(s.trapScale) : 1.0
        );
      }
      if (u.u_trapRotate) gl.uniform1f(u.u_trapRotate, Number(s.trapRotate) || 0.0);
      if (u.u_trapBlend) {
        gl.uniform1f(
          u.u_trapBlend,
          s.trapBlend !== undefined ? Number(s.trapBlend) : 0.5
        );
      }

      if (u.u_lightStrength) gl.uniform1f(u.u_lightStrength, Number(s.lightStrength) || 0.0);
      if (u.u_lightAzimuth) {
        gl.uniform1f(
          u.u_lightAzimuth,
          s.lightAzimuth !== undefined ? Number(s.lightAzimuth) : 0.785398
        );
      }
      if (u.u_lightElevation) {
        gl.uniform1f(
          u.u_lightElevation,
          s.lightElevation !== undefined ? Number(s.lightElevation) : 0.785398
        );
      }
      if (u.u_lightGloss) {
        gl.uniform1f(
          u.u_lightGloss,
          s.lightGloss !== undefined ? Number(s.lightGloss) : 0.5
        );
      }
      if (u.u_lightRelief) {
        gl.uniform1f(
          u.u_lightRelief,
          s.lightRelief !== undefined ? Number(s.lightRelief) : 1.0
        );
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
      if (u.u_paletteTex) gl.uniform1i(u.u_paletteTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.refTex);
      if (u.u_refTex) gl.uniform1i(u.u_refTex, 1);
      if (u.u_refLen) gl.uniform1i(u.u_refLen, this.refLen);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      if (targetFbo) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }

      const glErr = gl.getError();
      if (glErr !== gl.NO_ERROR) {
        console.warn('WebGL draw error:', glErr);
      }
    }

    render(stateObj) {
      this._lastState = stateObj ? Object.assign({}, stateObj) : {};
      const width = Math.max(1, this.canvas.width | 0);
      const height = Math.max(1, this.canvas.height | 0);
      this._drawInternal(this._lastState, width, height, null);
    }

    renderToSize(stateObj, width, height) {
      const gl = this.gl;
      const maxDims = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
      const maxW = maxDims ? maxDims[0] : 4096;
      const maxH = maxDims ? maxDims[1] : 4096;
      const targetW = Math.max(1, Math.min(Math.floor(width), maxW));
      const targetH = Math.max(1, Math.min(Math.floor(height), maxH));

      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this._drawInternal(stateObj || this._lastState || {}, targetW, targetH, null);
      gl.finish();
      return this.canvas;
    }

    renderSnapshot(width, height, stateObj) {
      const gl = this.gl;
      const prevW = this.canvas.width;
      const prevH = this.canvas.height;
      const maxDims = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
      const maxW = maxDims ? maxDims[0] : 4096;
      const maxH = maxDims ? maxDims[1] : 4096;
      const targetW = Math.max(1, Math.min(Math.floor(width || prevW), maxW));
      const targetH = Math.max(1, Math.min(Math.floor(height || prevH), maxH));
      const activeState = stateObj || this._lastState || {};

      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this._drawInternal(activeState, targetW, targetH, null);
      gl.finish();

      let outCanvas = this.canvas;
      if (typeof document !== 'undefined') {
        const off = document.createElement('canvas');
        off.width = targetW;
        off.height = targetH;
        const ctx = off.getContext('2d');
        if (ctx) {
          ctx.drawImage(this.canvas, 0, 0, targetW, targetH);
          outCanvas = off;
        }
      }

      if (prevW > 0 && prevH > 0) {
        this.canvas.width = prevW;
        this.canvas.height = prevH;
        if (this._lastState) {
          this._drawInternal(this._lastState, prevW, prevH, null);
        }
      }
      return outCanvas;
    }

    _ensureSampleFbo(size) {
      const gl = this.gl;
      if (this._sampleFbo && this._sampleSize === size) {
        return;
      }
      if (this._sampleFbo) gl.deleteFramebuffer(this._sampleFbo);
      if (this._sampleTex) gl.deleteTexture(this._sampleTex);

      this._sampleTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this._sampleTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        size,
        size,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );

      this._sampleFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._sampleFbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        this._sampleTex,
        0
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this._sampleSize = size;
    }

    sampleLuminanceGrid(size) {
      const gridSize = Math.max(2, Math.min(256, Math.floor(size || 32)));
      const gl = this.gl;
      this._ensureSampleFbo(gridSize);

      const srcW = this.canvas.width | 0;
      const srcH = this.canvas.height | 0;
      let blitted = false;

      if (srcW > 0 && srcH > 0) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this._sampleFbo);
        gl.blitFramebuffer(
          0,
          0,
          srcW,
          srcH,
          0,
          0,
          gridSize,
          gridSize,
          gl.COLOR_BUFFER_BIT,
          gl.LINEAR
        );
        if (gl.getError() === gl.NO_ERROR) {
          blitted = true;
        }
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      }

      if (!blitted && this._lastState) {
        this._drawInternal(this._lastState, gridSize, gridSize, this._sampleFbo);
      }

      const rgba = new Uint8Array(gridSize * gridSize * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._sampleFbo);
      gl.readPixels(0, 0, gridSize, gridSize, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      const lum = new Float32Array(gridSize * gridSize);
      const inv255 = 1 / 255;
      for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
        lum[i] =
          (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) *
          inv255;
      }
      return lum;
    }

    destroy() {
      const gl = this.gl;
      for (const entry of this.programCache.values()) {
        gl.deleteProgram(entry.program);
      }
      this.programCache.clear();
      if (this.paletteTex) gl.deleteTexture(this.paletteTex);
      if (this.refTex) gl.deleteTexture(this.refTex);
      if (this._sampleTex) gl.deleteTexture(this._sampleTex);
      if (this._sampleFbo) gl.deleteFramebuffer(this._sampleFbo);
      if (this.vao) gl.deleteVertexArray(this.vao);
      this.paletteTex = null;
      this.refTex = null;
      this._sampleTex = null;
      this._sampleFbo = null;
      this.vao = null;
    }
  }

  FractalApp.FractalRenderer = FractalRenderer;
})(typeof window !== 'undefined' ? window : globalThis);
