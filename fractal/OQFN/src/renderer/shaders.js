/**
 * WebGL2 GLSL ES 3.00 shaders for ABYSSAL Infinite Zoom Fractal Studio.
 * - Pass 1A: Arbitrary-precision Perturbation Shader (FE float-exponent + Zhuoran Rebasing)
 * - Pass 1B: Direct / Morph Lab / Custom Complex Expression Shader
 * - Pass 2:  3D Relief Sobel Shading, Histogram Equalization, Orbit Trap & Split-View Compositor
 */

import { GLSL_COMPLEX_HELPERS } from '../math/expr-compiler.js';

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  // Fullscreen triangle from gl_VertexID (0, 1, 2)
  float x = float((gl_VertexID & 1) << 2) - 1.0;
  float y = float((gl_VertexID & 2) << 1) - 1.0;
  vUv = vec2(x, y) * 0.5 + 0.5;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

const OPTICS_AND_TRAPS_GLSL = /* glsl */ `
// Feature 8: Optics & Coordinate Lenses
// Returns transformed normalized screen coordinates centered at (0,0)
vec2 applyOptics(vec2 p, int opticsMode, float param, float aspect) {
  if (opticsMode == 0) return p;
  if (opticsMode == 1) {
    // Log-Polar Unwrap: maps (x, y) -> exp(x) * (cos(y), sin(y))
    // Unrolls spirals into repeating horizontal bands as you zoom/pan!
    float ang = p.y * 3.14159265;
    float rad = exp(clamp(p.x * (1.2 + param * 1.5), -6.0, 6.0));
    return vec2(rad * cos(ang), rad * sin(ang));
  }
  if (opticsMode == 2) {
    // Kaleidoscope N-fold mirror symmetry
    float folds = max(3.0, floor(3.0 + param * 13.0));
    float r = length(p);
    float a = atan(p.y, p.x);
    float sector = 6.283185307 / folds;
    a = mod(a, sector);
    if (a > 0.5 * sector) a = sector - a;
    return vec2(r * cos(a), r * sin(a));
  }
  if (opticsMode == 3) {
    // Mobius Warp: (z + b) / (b*z + 1)
    float s = param * 0.65;
    vec2 num = p + vec2(s, s * 0.35);
    vec2 den = vec2(1.0 + s * p.x - s * 0.35 * p.y, s * p.y + s * 0.35 * p.x);
    float d2 = max(dot(den, den), 1e-6);
    return vec2(num.x * den.x + num.y * den.y, num.y * den.x - num.x * den.y) / d2;
  }
  if (opticsMode == 4) {
    // Droste Conformal Spiral Twist
    float r = max(length(p), 1e-5);
    float a = atan(p.y, p.x) + param * 2.4 * log(r + 0.05);
    return vec2(r * cos(a), r * sin(a));
  }
  return p;
}

// Feature 6: Orbit Trap distance metric
float evalTrap(vec2 z, int trapType, float trapScale, float trapAngle) {
  if (trapType == 0) return 1e9;
  float ca = cos(trapAngle);
  float sa = sin(trapAngle);
  vec2 p = vec2(ca * z.x - sa * z.y, sa * z.x + ca * z.y) * max(0.05, trapScale);
  if (trapType == 1) {
    // Crosshair axes
    return min(abs(p.x), abs(p.y));
  }
  if (trapType == 2) {
    // Ring / Circle (unit radius)
    return abs(length(p) - 1.0);
  }
  if (trapType == 3) {
    // Pickover Stalks (hyperbolic cross)
    return min(abs(p.x * p.y), min(abs(p.x), abs(p.y))) * 1.4;
  }
  if (trapType == 4) {
    // Golden Spiral
    float r = max(length(p), 1e-5);
    float th = atan(p.y, p.x);
    float spiralR = exp(0.3063489 * th);
    float k = log(r / max(spiralR, 1e-5)) / 1.924847; // 2*pi*0.3063489
    float fracK = abs(fract(k + 0.5) - 0.5);
    return fracK * r * 0.6;
  }
  if (trapType == 5) {
    // 5-Pointed Star Polygon
    float r = length(p);
    float th = atan(p.y, p.x);
    float starR = 0.75 + 0.35 * cos(5.0 * th);
    return abs(r - starR);
  }
  if (trapType == 6) {
    // Grid Lattice
    vec2 g = abs(fract(p * 0.8 + 0.5) - 0.5);
    return min(g.x, g.y);
  }
  return 1e9;
}
`;

/**
 * Pass 1A: Perturbation Fragment Shader with extended float-exponent (FE)
 * and Zhuoran automatic rebasing. Supports all 8 built-in formulas at arbitrary zoom.
 */
export const PERTURBATION_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uOrbitTex;
uniform int uOrbitLen;
uniform int uFormula;     // 0:mandelbrot, 1:burning_ship, 2:tricorn, 3:cubic, 4:quartic, 5:celtic, 6:perp_ship, 7:phoenix
uniform int uMaxIter;
uniform float uAspect;
uniform float uScaleMant; // scale = uScaleMant * 2^uScaleExp
uniform int uScaleExp;
// Offset from reference point to screen center: (center - ref) = m * 2^e
uniform vec2 uRefOffMant;
uniform ivec2 uRefOffExp;
uniform int uJuliaMode;
uniform vec2 uJuliaC;
uniform float uPhoenixP;

// Optics & Orbit Traps
uniform int uOpticsMode;
uniform float uOpticsParam;
uniform int uTrapType;
uniform float uTrapScale;
uniform float uTrapAngle;

${OPTICS_AND_TRAPS_GLSL}

// Extended Float-Exponent Complex Number: value = m * 2^e
struct FE {
  vec2 m;
  int e;
};

FE feNorm(vec2 m, int e) {
  float a = max(abs(m.x), abs(m.y));
  if (a == 0.0) return FE(vec2(0.0), -100000);
  // frexp-like normalization in GLSL
  int k = int(floor(log2(a)));
  float s = exp2(float(-k));
  return FE(m * s, e + k);
}

FE feFromScalarExp(float x, float y, int e) {
  return feNorm(vec2(x, y), e);
}

FE feAdd(FE a, FE b) {
  if (a.e < -50000) return b;
  if (b.e < -50000) return a;
  if (a.e < b.e) {
    int de = clamp(a.e - b.e, -40, 0);
    vec2 m = b.m + a.m * exp2(float(de));
    return feNorm(m, b.e);
  } else {
    int de = clamp(b.e - a.e, -40, 0);
    vec2 m = a.m + b.m * exp2(float(de));
    return feNorm(m, a.e);
  }
}

FE feSub(FE a, FE b) {
  return feAdd(a, FE(-b.m, b.e));
}

FE feMul(FE a, FE b) {
  if (a.e < -50000 || b.e < -50000) return FE(vec2(0.0), -100000);
  vec2 m = vec2(a.m.x * b.m.x - a.m.y * b.m.y, a.m.x * b.m.y + a.m.y * b.m.x);
  return feNorm(m, a.e + b.e);
}

FE feMulZ(vec2 Z, FE d) {
  if (d.e < -50000) return d;
  vec2 m = vec2(Z.x * d.m.x - Z.y * d.m.y, Z.x * d.m.y + Z.y * d.m.x);
  return feNorm(m, d.e);
}

FE feScale(FE a, float s) {
  return feNorm(a.m * s, a.e);
}

vec2 feToVec2(FE a) {
  if (a.e < -120) return vec2(0.0);
  if (a.e > 120) return a.m * exp2(120.0);
  return a.m * exp2(float(a.e));
}

// Compute |X + d| - |X| in FE without underflow even when d.e << 0!
// Uses: |X + d| - |X| = d (if X >= 0 && X + d >= 0), -d (if X < 0 && X + d < 0), etc.
float diffabsScalar(float X, float dm, int de) {
  if (de < -50000) return 0.0;
  // Compare |d| against |X|: log2(|X|) - de
  if (abs(X) < 1e-30) {
    return abs(dm) * exp2(float(clamp(de, -120, 120)));
  }
  float logX = log2(abs(X));
  float logRatio = float(de) - logX; // log2(|dm * 2^de| / |X|)
  if (logRatio < -26.0) {
    // |d| << |X|, no sign flip possible!
    float dVal = dm * exp2(float(clamp(de, -120, 120)));
    return X >= 0.0 ? dVal : -dVal;
  }
  // Safe to evaluate in float since de is near logX
  float dVal = dm * exp2(float(clamp(de, -120, 120)));
  return abs(X + dVal) - abs(X);
}

FE diffabsFE(vec2 Z, FE d) {
  // Returns FE representation of (|Z.x + d.x| - |Z.x|, |Z.y + d.y| - |Z.y|)
  // Preserve exact exponent when no sign flip occurs!
  int ex = d.e;
  float mx = d.m.x;
  float my = d.m.y;
  if (d.e < -50000) return d;

  float rx = mx;
  float ry = my;
  // X component
  if (abs(Z.x) < 1e-28) {
    rx = abs(mx);
  } else if (float(d.e) - log2(abs(Z.x)) < -20.0) {
    rx = Z.x >= 0.0 ? mx : -mx;
  } else {
    float dv = mx * exp2(float(clamp(d.e, -120, 120)));
    float res = abs(Z.x + dv) - abs(Z.x);
    rx = res * exp2(float(-clamp(d.e, -120, 120)));
  }
  // Y component
  if (abs(Z.y) < 1e-28) {
    ry = abs(my);
  } else if (float(d.e) - log2(abs(Z.y)) < -20.0) {
    ry = Z.y >= 0.0 ? my : -my;
  } else {
    float dv = my * exp2(float(clamp(d.e, -120, 120)));
    float res = abs(Z.y + dv) - abs(Z.y);
    ry = res * exp2(float(-clamp(d.e, -120, 120)));
  }
  return feNorm(vec2(rx, ry), d.e);
}

vec4 fetchOrbit(int idx) {
  return texelFetch(uOrbitTex, ivec2(idx & 1023, idx >> 10), 0);
}

vec2 stepBuiltinDirect(int formula, vec2 z, vec2 c, vec2 zPrev, float p) {
  float x2 = z.x * z.x;
  float y2 = z.y * z.y;
  if (formula == 0) return vec2(x2 - y2, 2.0 * z.x * z.y) + c;
  if (formula == 1) return vec2(x2 - y2, 2.0 * abs(z.x) * abs(z.y)) + c;
  if (formula == 2) return vec2(x2 - y2, -2.0 * z.x * z.y) + c;
  if (formula == 3) return vec2(z.x * (x2 - 3.0 * y2), z.y * (3.0 * x2 - y2)) + c;
  if (formula == 4) {
    float a = x2 - y2;
    float b = 2.0 * z.x * z.y;
    return vec2(a * a - b * b, 2.0 * a * b) + c;
  }
  if (formula == 5) return vec2(abs(x2 - y2), 2.0 * z.x * z.y) + c;
  if (formula == 6) return vec2(x2 - y2, -2.0 * z.x * abs(z.y)) + c;
  return vec2(x2 - y2, 2.0 * z.x * z.y) + c + p * zPrev;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec2 screenP = vec2(ndc.x * uAspect, ndc.y);
  screenP = applyOptics(screenP, uOpticsMode, uOpticsParam, uAspect);

  // Pixel offset relative to screen center: screenP * uScaleMant * 2^uScaleExp
  FE pixOff = feNorm(screenP * uScaleMant, uScaleExp);

  // Reference center offset: (center - ref)
  FE cxOff = feNorm(vec2(uRefOffMant.x, 0.0), uRefOffExp.x);
  FE cyOff = feNorm(vec2(0.0, uRefOffMant.y), uRefOffExp.y);
  FE deltaC = feAdd(feAdd(cxOff, cyOff), pixOff);

  FE d;
  FE dPrev = FE(vec2(0.0), -100000);
  if (uJuliaMode == 1) {
    d = deltaC;
    deltaC = FE(vec2(0.0), -100000);
  } else {
    d = deltaC;
  }

  int refIter = 0;
  // For Julia, Z_0 is non-zero so iteration 0 starts at refIter=0 with d = deltaZ0
  // For Mandelbrot-family, Z_0 = 0, so at iter 0, Z_1 = c -> d_1 = deltaC.
  if (uJuliaMode == 0) {
    refIter = 1;
    if (refIter >= uOrbitLen) refIter = 0;
  }

  float minTrap = 1e9;
  float finalZ2 = 0.0;
  int escapedIter = -1;
  float bailout2 = 65536.0; // 256^2 for super smooth coloring
  bool directFallback = false;
  vec2 directZ = vec2(0.0);
  vec2 directZPrev = vec2(0.0);

  for (int iter = 0; iter < 32768; iter++) {
    if (iter >= uMaxIter) break;

    if (directFallback) {
      float z2 = dot(directZ, directZ);
      if (uTrapType > 0) {
        minTrap = min(minTrap, evalTrap(directZ, uTrapType, uTrapScale, uTrapAngle));
      }
      if (z2 > bailout2) {
        finalZ2 = z2;
        escapedIter = iter;
        break;
      }
      vec2 nextDirect = stepBuiltinDirect(uFormula, directZ, uJuliaC, directZPrev, uPhoenixP);
      directZPrev = directZ;
      directZ = nextDirect;
      continue;
    }

    vec4 orb = fetchOrbit(refIter);
    vec2 Z = orb.xy;
    vec2 Zprev = orb.zw;

    vec2 dv = feToVec2(d);
    vec2 z = Z + dv;
    float z2 = dot(z, z);

    if (uTrapType > 0) {
      minTrap = min(minTrap, evalTrap(z, uTrapType, uTrapScale, uTrapAngle));
    }

    if (z2 > bailout2) {
      finalZ2 = z2;
      escapedIter = iter;
      break;
    }

    if (uJuliaMode == 1 && refIter >= uOrbitLen - 1) {
      directFallback = true;
      directZPrev = Zprev + feToVec2(dPrev);
      vec2 nextDirect = stepBuiltinDirect(uFormula, z, uJuliaC, directZPrev, uPhoenixP);
      directZPrev = z;
      directZ = nextDirect;
      continue;
    }

    // Zhuoran Automatic Rebasing in extended-exponent FE:
    // Avoids float32 underflow of d when Z returns near 0 at ultra-deep zoom.
    if (uJuliaMode == 0) {
      FE zFE = feAdd(feNorm(Z, 0), d);
      bool closerToOrigin = (zFE.e < d.e) || (zFE.e == d.e && dot(zFE.m, zFE.m) < dot(d.m, d.m));
      if (closerToOrigin || refIter >= uOrbitLen - 1) {
        d = zFE;
        if (uFormula == 7) {
          dPrev = feAdd(feNorm(Zprev, 0), dPrev);
        }
        refIter = 0;
        orb = fetchOrbit(0);
        Z = orb.xy;
        Zprev = orb.zw;
      }
    }

    // Perturbation step: compute next d
    FE nextD;
    if (uFormula == 0) {
      // Mandelbrot: d' = 2*Z*d + d^2 + dc
      FE t1 = feScale(feMulZ(Z, d), 2.0);
      FE t2 = feMul(d, d);
      nextD = feAdd(feAdd(t1, t2), deltaC);
    } else if (uFormula == 1) {
      // Burning Ship: Z_next = (|Zx| + i|Zy|)^2 + C
      // Let u = diffabs(|Z|, d) so |Z + d| = |Z| + u, and AZ = abs(Z)
      FE u = diffabsFE(Z, d);
      vec2 AZ = abs(Z);
      FE t1 = feScale(feMulZ(AZ, u), 2.0);
      FE t2 = feMul(u, u);
      nextD = feAdd(feAdd(t1, t2), deltaC);
    } else if (uFormula == 2) {
      // Tricorn: conj(Z + d)^2 + C => conj(d)
      FE dc = FE(vec2(d.m.x, -d.m.y), d.e);
      vec2 Zc = vec2(Z.x, -Z.y);
      FE t1 = feScale(feMulZ(Zc, dc), 2.0);
      FE t2 = feMul(dc, dc);
      nextD = feAdd(feAdd(t1, t2), deltaC);
    } else if (uFormula == 3) {
      // Cubic: d' = 3*Z^2*d + 3*Z*d^2 + d^3 + dc
      vec2 Z2 = vec2(Z.x * Z.x - Z.y * Z.y, 2.0 * Z.x * Z.y);
      FE d2f = feMul(d, d);
      FE t1 = feScale(feMulZ(Z2, d), 3.0);
      FE t2 = feScale(feMulZ(Z, d2f), 3.0);
      FE t3 = feMul(d2f, d);
      nextD = feAdd(feAdd(feAdd(t1, t2), t3), deltaC);
    } else if (uFormula == 4) {
      // Quartic: 4*Z^3*d + 6*Z^2*d^2 + 4*Z*d^3 + d^4 + dc
      vec2 Z2 = vec2(Z.x * Z.x - Z.y * Z.y, 2.0 * Z.x * Z.y);
      vec2 Z3 = vec2(Z2.x * Z.x - Z2.y * Z.y, Z2.x * Z.y + Z2.y * Z.x);
      FE d2f = feMul(d, d);
      FE d3f = feMul(d2f, d);
      FE d4f = feMul(d2f, d2f);
      FE t1 = feScale(feMulZ(Z3, d), 4.0);
      FE t2 = feScale(feMulZ(Z2, d2f), 6.0);
      FE t3 = feScale(feMulZ(Z, d3f), 4.0);
      nextD = feAdd(feAdd(feAdd(feAdd(t1, t2), t3), d4f), deltaC);
    } else if (uFormula == 5) {
      // Celtic: |x^2 - y^2| + i*(2xy) + c
      // Real part of Z^2: Rx = Zx^2 - Zy^2; deltaRx = 2*Zx*dx + dx^2 - 2*Zy*dy - dy^2
      FE dx = feNorm(vec2(d.m.x, 0.0), d.e);
      FE dy = feNorm(vec2(d.m.y, 0.0), d.e);
      FE dRx = feSub(feAdd(feScale(feNorm(vec2(Z.x * d.m.x, 0.0), d.e), 2.0), feMul(dx, dx)),
                     feAdd(feScale(feNorm(vec2(Z.y * d.m.y, 0.0), d.e), 2.0), feMul(dy, dy)));
      float Rx = Z.x * Z.x - Z.y * Z.y;
      FE absDRx = diffabsFE(vec2(Rx, 0.0), dRx);
      // Imag part: 2*(Zx*dy + Zy*dx + dx*dy)
      FE dIy = feScale(feAdd(feAdd(feNorm(vec2(Z.x * d.m.y, 0.0), d.e),
                                   feNorm(vec2(Z.y * d.m.x, 0.0), d.e)),
                             feMul(dx, dy)), 2.0);
      FE combined = feAdd(FE(vec2(absDRx.m.x, 0.0), absDRx.e), FE(vec2(0.0, dIy.m.x), dIy.e));
      nextD = feAdd(combined, deltaC);
    } else if (uFormula == 6) {
      // Perpendicular Burning Ship: (x - i|y|)^2 + c
      FE uy = diffabsFE(vec2(0.0, Z.y), FE(vec2(0.0, d.m.y), d.e));
      FE dx = FE(vec2(d.m.x, 0.0), d.e);
      FE u = feSub(dx, FE(vec2(0.0, uy.m.y), uy.e)); // (dx, -uy)
      vec2 AZ = vec2(Z.x, -abs(Z.y));
      FE t1 = feScale(feMulZ(AZ, u), 2.0);
      FE t2 = feMul(u, u);
      nextD = feAdd(feAdd(t1, t2), deltaC);
    } else {
      // Phoenix: z^2 + c + p * z_prev
      FE t1 = feScale(feMulZ(Z, d), 2.0);
      FE t2 = feMul(d, d);
      FE tp = feScale(dPrev, uPhoenixP);
      dPrev = d;
      nextD = feAdd(feAdd(feAdd(t1, t2), tp), deltaC);
    }

    d = nextD;
    refIter++;
  }

  float smoothVal = -1.0;
  float phase = 0.0;
  if (escapedIter >= 0) {
    float pwr = (uFormula == 3) ? 3.0 : (uFormula == 4) ? 4.0 : 2.0;
    float logZn = 0.5 * log(max(finalZ2, 1.0001));
    float nu = log(max(logZn / log(256.0), 1e-6)) / log(pwr);
    smoothVal = max(0.0, float(escapedIter) + 1.0 - nu);
    vec4 orb = fetchOrbit(min(refIter, uOrbitLen - 1));
    vec2 zFinal = directFallback ? directZ : (orb.xy + feToVec2(d));
    phase = atan(zFinal.y, zFinal.x);
  } else {
    // Interior: store final |z| in phase channel for subtle interior texture
    vec4 orb = fetchOrbit(min(refIter, uOrbitLen - 1));
    vec2 zFinal = directFallback ? directZ : (orb.xy + feToVec2(d));
    phase = length(zFinal);
  }

  fragColor = vec4(smoothVal, minTrap, phase, float(escapedIter >= 0 ? 1 : 0));
}
`;

/**
 * Build Pass 1B Fragment Shader for Custom Expressions & Morph Lab (Homotopy).
 */
export function buildDirectShader({ exprA, exprB, isConvergent }) {
  const stepA = exprA || 'cmul(z, z) + c';
  const stepB = exprB || 'cmul(z, z) + c';
  return /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragColor;

uniform int uMaxIter;
uniform float uAspect;
uniform vec2 uCenterHi;
uniform vec2 uCenterLo;
uniform vec2 uHalfHeightDF;
uniform float uMorphT;
uniform float uParamP;
uniform int uJuliaMode;
uniform vec2 uJuliaC;
uniform float uPowerHint;

uniform int uOpticsMode;
uniform float uOpticsParam;
uniform int uTrapType;
uniform float uTrapScale;
uniform float uTrapAngle;

${GLSL_COMPLEX_HELPERS}
${OPTICS_AND_TRAPS_GLSL}

// Emulated double-float (df64) helpers for deep coordinate precision
vec2 dfTwoSum(float a, float b) {
  float s = a + b;
  float v = s - a;
  float e = (a - (s - v)) + (b - v);
  return vec2(s, e);
}

vec2 dfTwoProd(float a, float b) {
  float p = a * b;
  float ca = 4097.0 * a;
  float ah = ca - (ca - a);
  float al = a - ah;
  float cb = 4097.0 * b;
  float bh = cb - (cb - b);
  float bl = b - bh;
  float err = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
  return vec2(p, err);
}

vec2 dfAdd(vec2 a, vec2 b) {
  vec2 s = dfTwoSum(a.x, b.x);
  s.y += a.y + b.y;
  return dfTwoSum(s.x, s.y);
}

vec2 dfMul(vec2 a, vec2 b) {
  vec2 p = dfTwoProd(a.x, b.x);
  p.y += a.x * b.y + a.y * b.x;
  return dfTwoSum(p.x, p.y);
}

vec2 evalA(vec2 z, vec2 c) {
  return ${stepA};
}
vec2 evalB(vec2 z, vec2 c) {
  return ${stepB};
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec2 screenP = vec2(ndc.x * uAspect, ndc.y);
  screenP = applyOptics(screenP, uOpticsMode, uOpticsParam, uAspect);
  vec2 cxDF = dfAdd(vec2(uCenterHi.x, uCenterLo.x), dfMul(vec2(screenP.x, 0.0), uHalfHeightDF));
  vec2 cyDF = dfAdd(vec2(uCenterHi.y, uCenterLo.y), dfMul(vec2(screenP.y, 0.0), uHalfHeightDF));
  vec2 coord = vec2(cxDF.x + cxDF.y, cyDF.x + cyDF.y);

  vec2 z = (uJuliaMode == 1) ? coord : vec2(0.0, 0.0);
  vec2 c = (uJuliaMode == 1) ? uJuliaC : coord;
  ${isConvergent ? 'if (uJuliaMode == 0) z = coord;' : ''}

  float minTrap = 1e9;
  int hitIter = -1;
  float finalZ2 = 0.0;
  float lastStep2 = 1.0;
  float bailout2 = 65536.0;

  for (int iter = 0; iter < 4096; iter++) {
    if (iter >= uMaxIter) break;
    vec2 zA = evalA(z, c);
    vec2 zNext = (uMorphT <= 0.0001) ? zA : mix(zA, evalB(z, c), uMorphT);

    if (uTrapType > 0) {
      minTrap = min(minTrap, evalTrap(zNext, uTrapType, uTrapScale, uTrapAngle));
    }

    vec2 dz = zNext - z;
    lastStep2 = dot(dz, dz);
    z = zNext;
    float z2 = dot(z, z);

    ${
      isConvergent
        ? `
    if (lastStep2 < 1e-8) {
      hitIter = iter;
      finalZ2 = z2;
      break;
    }`
        : `
    if (z2 > bailout2 || isnan(z2) || isinf(z2)) {
      hitIter = iter;
      finalZ2 = min(z2, 1e12);
      break;
    }`
    }
  }

  float smoothVal = -1.0;
  float phase = atan(z.y, z.x);
  if (hitIter >= 0) {
    ${
      isConvergent
        ? `smoothVal = float(hitIter) + clamp(1.0 - log(max(sqrt(lastStep2), 1e-10)) / log(1e-4), 0.0, 1.0);`
        : `
    float pwr = max(1.5, uPowerHint);
    float logZn = 0.5 * log(max(finalZ2, 1.0001));
    float nu = log(max(logZn / log(256.0), 1e-6)) / log(pwr);
    smoothVal = max(0.0, float(hitIter) + 1.0 - nu);`
    }
  } else {
    phase = length(z);
  }

  fragColor = vec4(smoothVal, minTrap, phase, float(hitIter >= 0 ? 1 : 0));
}
`;
}

/**
 * Pass 2: Shading, Palette, Histogram Equalization, 3D Relief Lighting,
 * Orbit Trap Blending, Nebulabrot Composite, and Split-View Comparator.
 */
export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uFieldA;
uniform sampler2D uFieldB;
uniform sampler2D uPaletteA;
uniform sampler2D uPaletteB;
uniform sampler2D uCdfTex;
uniform sampler2D uNebulaTex;

uniform vec2 uResolution;
uniform float uMaxIter;
uniform float uPalettePhase;
uniform float uPaletteFreq;
uniform float uTrapMix;
uniform int uTrapType;
uniform int uHistEq;

// 3D Relief Lighting
uniform int uReliefOn;
uniform vec2 uLightPos;    // normalized 0..1
uniform float uLightHeight;
uniform float uBumpStrength;
uniform float uGloss;

// Split-View
uniform int uSplitOn;
uniform float uSplitX;     // 0..1

// Nebulabrot
uniform int uNebulaMode;   // 0: off, 1: standalone, 2: additive overlay
uniform float uNebulaGain;

float sampleHeight(sampler2D tex, vec2 uv) {
  vec4 f = texture(tex, uv);
  if (f.x < 0.0) {
    // Interior gentle plateau with subtle trap relief
    float tr = (uTrapType > 0) ? exp(-f.y * 3.0) * 0.15 : 0.0;
    return 1.0 + tr;
  }
  float norm = log(1.0 + f.x) / log(1.0 + max(uMaxIter, 16.0));
  float tr = (uTrapType > 0) ? exp(-f.y * 4.0) * uTrapMix * 0.25 : 0.0;
  return clamp(norm, 0.0, 1.0) * 0.85 + tr;
}

vec3 shadeField(vec2 uv, sampler2D fieldTex, sampler2D palTex) {
  vec4 data = texture(fieldTex, uv);
  float smoothIter = data.x;
  float trapDist = data.y;
  float phase = data.z;

  vec3 baseCol;
  if (smoothIter < 0.0) {
    // Interior coloring: deep obsidian with optional subtle orbit trap glow
    baseCol = vec3(0.015, 0.018, 0.03);
    if (uTrapType > 0 && uTrapMix > 0.01) {
      float tg = exp(-trapDist * 4.5);
      vec3 trapCol = texture(palTex, vec2(fract(tg * 0.8 + uPalettePhase), 0.5)).rgb;
      baseCol = mix(baseCol, trapCol * 0.75, clamp(tg * uTrapMix, 0.0, 1.0));
    }
  } else {
    float t;
    if (uHistEq == 1) {
      float norm = clamp(log(1.0 + smoothIter) / log(1.0 + max(uMaxIter, 16.0)), 0.0, 1.0);
      float eq = texture(uCdfTex, vec2(norm, 0.5)).r;
      t = fract(eq * max(0.25, uPaletteFreq * 0.45) + uPalettePhase);
    } else {
      t = fract(log(1.0 + smoothIter) * 0.16 * uPaletteFreq + uPalettePhase);
    }
    baseCol = texture(palTex, vec2(t, 0.5)).rgb;

    if (uTrapType > 0 && uTrapMix > 0.01) {
      float tg = exp(-trapDist * 5.0);
      vec3 trapCol = texture(palTex, vec2(fract(t + 0.35 + trapDist * 0.25), 0.5)).rgb;
      baseCol = mix(baseCol, trapCol * 1.15 + vec3(0.08 * tg), clamp(tg * uTrapMix, 0.0, 1.0));
    }
  }

  if (uReliefOn == 1) {
    vec2 px = 1.0 / max(uResolution, vec2(1.0));
    float tl = sampleHeight(fieldTex, uv + vec2(-px.x,  px.y));
    float tc = sampleHeight(fieldTex, uv + vec2( 0.0,   px.y));
    float tr = sampleHeight(fieldTex, uv + vec2( px.x,  px.y));
    float ml = sampleHeight(fieldTex, uv + vec2(-px.x,  0.0));
    float mr = sampleHeight(fieldTex, uv + vec2( px.x,  0.0));
    float bl = sampleHeight(fieldTex, uv + vec2(-px.x, -px.y));
    float bc = sampleHeight(fieldTex, uv + vec2( 0.0,  -px.y));
    float br = sampleHeight(fieldTex, uv + vec2( px.x, -px.y));

    float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
    float gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);
    vec3 N = normalize(vec3(-gx * uBumpStrength, gy * uBumpStrength, 1.0));

    vec3 L = normalize(vec3((uLightPos - uv) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0), uLightHeight));
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 H = normalize(L + V);

    float diff = max(dot(N, L), 0.0);
    float spec = pow(max(dot(N, H), 0.0), mix(8.0, 96.0, uGloss)) * (0.25 + 0.9 * uGloss);
    float rim = pow(1.0 - max(N.z, 0.0), 2.5) * 0.22;

    baseCol = baseCol * (0.28 + 0.95 * diff) + vec3(spec) * mix(vec3(1.0), baseCol, 0.25) + baseCol * rim;
  }

  return clamp(baseCol, 0.0, 1.0);
}

void main() {
  vec3 col;
  if (uNebulaMode == 1) {
    vec3 neb = texture(uNebulaTex, vUv).rgb * uNebulaGain;
    // Tone-map Nebulabrot HDR density
    col = 1.0 - exp(-neb);
    col = pow(col, vec3(0.85));
  } else {
    if (uSplitOn == 1 && vUv.x >= uSplitX) {
      col = shadeField(vUv, uFieldB, uPaletteB);
    } else {
      col = shadeField(vUv, uFieldA, uPaletteA);
    }
    if (uNebulaMode == 2) {
      vec3 neb = (1.0 - exp(-texture(uNebulaTex, vUv).rgb * uNebulaGain));
      col = clamp(col + neb * 0.8, 0.0, 1.0);
    }
    if (uSplitOn == 1) {
      float distPx = abs(vUv.x - uSplitX) * uResolution.x;
      if (distPx < 1.5) {
        col = mix(col, vec3(0.13, 0.83, 0.93), 0.9);
      }
    }
  }

  fragColor = vec4(col, 1.0);
}
`;
