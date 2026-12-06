// WebGL2 GLSL ES 3.00 Shader Builders for the Infinite Zoom Fractal Observatory.
// Supports 2-pass rendering (Float Compute FBO -> 3D Relighting & Dual A/B Display),
// FP32 (all formulas + live custom + morphing), DF64 double-float, and
// Arbitrary-Precision Floatexp Perturbation + Zhuoran Rebasing.

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const COMPLEX_MATH_GLSL = `
const float PI = 3.14159265358979323846;

vec2 cmul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

vec2 cdiv(vec2 a, vec2 b) {
  float d = dot(b, b) + 1e-30;
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d;
}

vec2 cpow_int(vec2 z, int n) {
  vec2 res = vec2(1.0, 0.0);
  vec2 base = z;
  for (int k = 0; k < 8; k++) {
    if (k >= n) break;
    res = cmul(res, base);
  }
  return res;
}

vec2 cexp(vec2 z) {
  float r = exp(clamp(z.x, -40.0, 40.0));
  return r * vec2(cos(z.y), sin(z.y));
}

vec2 clog(vec2 z) {
  return vec2(log(max(length(z), 1e-20)), atan(z.y, z.x));
}

vec2 cpow(vec2 z, vec2 w) {
  float r2 = dot(z, z);
  if (r2 < 1e-24) return vec2(0.0);
  return cexp(cmul(w, clog(z)));
}

vec2 cpow_real(vec2 z, float p) {
  float r = length(z);
  if (r < 1e-20) return vec2(0.0);
  float a = atan(z.y, z.x) * p;
  float rp = pow(r, p);
  return rp * vec2(cos(a), sin(a));
}

vec2 csin(vec2 z) {
  float ey = clamp(z.y, -20.0, 20.0);
  return vec2(sin(z.x) * cosh(ey), cos(z.x) * sinh(ey));
}

vec2 ccos(vec2 z) {
  float ey = clamp(z.y, -20.0, 20.0);
  return vec2(cos(z.x) * cosh(ey), -sin(z.x) * sinh(ey));
}

vec2 ctan(vec2 z) {
  return cdiv(csin(z), ccos(z));
}

vec2 csinh(vec2 z) {
  float ex = clamp(z.x, -20.0, 20.0);
  return vec2(sinh(ex) * cos(z.y), cosh(ex) * sin(z.y));
}

vec2 ccosh(vec2 z) {
  float ex = clamp(z.x, -20.0, 20.0);
  return vec2(cosh(ex) * cos(z.y), sinh(ex) * sin(z.y));
}

vec2 csqrt(vec2 z) {
  float r = length(z);
  if (r < 1e-24) return vec2(0.0);
  float a = atan(z.y, z.x) * 0.5;
  return sqrt(r) * vec2(cos(a), sin(a));
}
`;

const WARP_AND_TRAP_GLSL = `
uniform int uWarpMode;
uniform float uSphereYaw;
uniform float uSpherePitch;
uniform float uKaleidoN;
uniform float uDrosteTwist;

uniform int uTrapMode;
uniform vec2 uTrapPts[32];
uniform int uTrapCount;
uniform float uStripeFreq;

vec2 applyWarp(vec2 p, out float sphereMask) {
  sphereMask = 1.0;
  if (uWarpMode == 0) {
    return p;
  }
  if (uWarpMode == 1) {
    // Interactive 3D Riemann Sphere + stereographic projection
    float R = 0.86;
    float r2 = dot(p, p) / (R * R);
    if (r2 > 1.0) {
      sphereMask = 0.0;
      return p;
    }
    vec3 n = vec3(p.x / R, p.y / R, sqrt(max(0.0, 1.0 - r2)));
    float cy = cos(uSphereYaw);
    float sy = sin(uSphereYaw);
    float cp = cos(uSpherePitch);
    float sp = sin(uSpherePitch);
    // Rotate X (pitch), then Y (yaw)
    vec3 n1 = vec3(n.x, n.y * cp - n.z * sp, n.y * sp + n.z * cp);
    vec3 n2 = vec3(n1.x * cy + n1.z * sy, n1.y, -n1.x * sy + n1.z * cy);
    sphereMask = 0.65 + 0.35 * max(0.0, n.z);
    return vec2(n2.x, n2.y) / max(0.04, 1.0 + n2.z);
  }
  if (uWarpMode == 2) {
    // Seamless Conformal Droste Log-Polar Spiral
    float r = max(length(p), 1e-6);
    float theta = atan(p.y, p.x);
    float lr = log(r);
    float a = (1.8 / (2.0 * PI)) * (1.0 + 0.35 * sin(uDrosteTwist));
    float period = 1.8;
    float u = mod(lr - a * theta + uDrosteTwist * 0.25, period) - period * 0.5;
    float v = theta * 2.0 + a * lr;
    return exp(u) * vec2(cos(v), sin(v));
  }
  // uWarpMode == 3: N-Fold Dihedral Kaleidoscope
  float r = length(p);
  float theta = atan(p.y, p.x);
  float seg = (2.0 * PI) / max(2.0, uKaleidoN);
  theta = mod(theta + PI, seg);
  theta = abs(theta - seg * 0.5);
  return r * vec2(cos(theta), sin(theta));
}

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-12), 0.0, 1.0);
  return length(pa - ba * h);
}

float evalTrap(vec2 z) {
  if (uTrapMode == 1) {
    return min(abs(z.x), abs(z.y));
  }
  if (uTrapMode == 2) {
    return abs(length(z) - 1.0);
  }
  if (uTrapMode == 3) {
    float r = max(length(z), 1e-5);
    float a = atan(z.y, z.x);
    float p = 0.306349 * 2.0 * PI;
    float m = mod(log(r) - 0.306349 * a, p);
    return min(m, p - m) * r * 0.45;
  }
  if (uTrapMode == 4) {
    float a = atan(z.y, z.x);
    float rStar = 0.68 + 0.32 * cos(5.0 * a);
    return abs(length(z) - rStar);
  }
  if (uTrapMode == 5) {
    return min(abs(z.x - sin(z.y)), abs(z.y - cos(z.x))) * 0.65;
  }
  if (uTrapMode == 6 && uTrapCount >= 2) {
    float d = 1e6;
    for (int k = 0; k < 31; k++) {
      if (k >= uTrapCount - 1) break;
      d = min(d, segDist(z, uTrapPts[k], uTrapPts[k + 1]));
    }
    return d;
  }
  return 1000.0;
}
`;

export function buildStandardShader(customGlsl = 'cmul(z, z) + c') {
  return `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragOut;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uScale; // half-height in complex units
uniform int uMaxIter;
uniform float uBailout2;
uniform int uFormula;
uniform int uMorphTarget;
uniform float uMorphLambda;
uniform float uPower;
uniform int uJuliaMode;
uniform vec2 uJuliaC;

${COMPLEX_MATH_GLSL}
${WARP_AND_TRAP_GLSL}

vec2 evalFormula(int fid, vec2 z, vec2 c, vec2 prevZ) {
  if (fid == 0) {
    return vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
  }
  if (fid == 1) {
    vec2 a = abs(z);
    return vec2(a.x * a.x - a.y * a.y, 2.0 * a.x * a.y) + c;
  }
  if (fid == 2) {
    return vec2(z.x * z.x - z.y * z.y, -2.0 * z.x * z.y) + c;
  }
  if (fid == 3) {
    return vec2(abs(z.x * z.x - z.y * z.y), 2.0 * z.x * z.y) + c;
  }
  if (fid == 4) {
    return vec2(abs(z.x * z.x - z.y * z.y), abs(2.0 * z.x * z.y)) + c;
  }
  if (fid == 5) {
    return cpow_real(z, uPower) + c;
  }
  if (fid == 6) {
    return vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c + (-0.5) * prevZ;
  }
  if (fid == 7) {
    vec2 z2 = cmul(z, z);
    vec2 z3 = cmul(z2, z) - vec2(1.0, 0.0);
    return z - cdiv(z3, 3.0 * z2) + c;
  }
  // fid == 8: Live Compiled Custom Formula
  return (${customGlsl});
}

void main() {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 screen = (vUv * 2.0 - 1.0) * vec2(aspect, 1.0);
  float sphereMask = 1.0;
  vec2 warped = applyWarp(screen, sphereMask);
  if (sphereMask <= 0.0) {
    fragOut = vec4(-2.0, 0.0, 0.0, 0.0);
    return;
  }

  vec2 coord = uCenter + warped * uScale;
  vec2 z = (uJuliaMode == 1) ? coord : (uFormula == 7 ? vec2(1.0, 0.0) : vec2(0.0));
  vec2 c = (uJuliaMode == 1) ? uJuliaC : coord;
  vec2 prevZ = vec2(0.0);

  float minTrap = 1000.0;
  float stripeSum = 0.0;
  float stripePrev = 0.0;
  float lyapSum = 0.0;
  float smoothIter = -1.0;
  float finalPhase = 0.0;
  int escapedAt = -1;

  for (int i = 0; i < 4096; i++) {
    if (i >= uMaxIter) break;

    float r2 = dot(z, z);
    if (i > 0) {
      if (uTrapMode > 0) {
        minTrap = min(minTrap, evalTrap(z));
      }
      float s = 0.5 * sin(uStripeFreq * atan(z.y, z.x)) + 0.5;
      stripePrev = stripeSum;
      stripeSum += s;
      float r = max(sqrt(r2), 1e-8);
      float d = (uFormula == 5) ? max(1e-8, uPower * pow(r, uPower - 1.0)) : max(1e-8, 2.0 * r);
      lyapSum += log(d);
    }

    if (r2 > uBailout2) {
      escapedAt = i;
      float logZn = 0.5 * log(r2);
      float deg = (uFormula == 5) ? max(1.5, uPower) : 2.0;
      float nu = log(max(logZn / log(deg), 1e-12)) / log(deg);
      smoothIter = float(i) + 1.0 - clamp(nu, 0.0, 1.0);
      finalPhase = atan(z.y, z.x);
      // Blend stripe average smoothly across escape step
      if (i > 1) {
        float frac = clamp(1.0 - nu, 0.0, 1.0);
        float avgCurr = stripeSum / float(i);
        float avgPrev = stripePrev / float(max(1, i - 1));
        stripeSum = mix(avgPrev, avgCurr, frac) * float(i);
      }
      break;
    }

    vec2 nextZ = evalFormula(uFormula, z, c, prevZ);
    if (uMorphLambda > 0.001 && uMorphTarget != uFormula) {
      vec2 nextB = evalFormula(uMorphTarget, z, c, prevZ);
      nextZ = mix(nextZ, nextB, uMorphLambda);
    }

    prevZ = z;
    z = nextZ;
  }

  float count = float(max(1, escapedAt >= 0 ? escapedAt : uMaxIter));
  float stripeAvg = stripeSum / count;
  float lyapAvg = lyapSum / count;
  if (escapedAt < 0) {
    finalPhase = atan(z.y, z.x);
    smoothIter = -1.0;
  }

  // Pack: R=smoothIter (<0 interior, -2 outside sphere), G=minTrap, B=stripeAvg, A=packed(phase, lyap)
  // Actually store aux in B/A cleanly: B = stripeAvg, A = lyapAvg (or phase encoded)
  // Pass 2 can select among metrics; encode phase in fract or separate: let's store
  // R = smoothIter, G = minTrap, B = stripeAvg, A = finalPhase + 100.0 * clamp(lyapAvg * 0.1 + 0.5, 0.0, 0.99)
  // Clean and exact! Better: let's unpack phase and lyap cleanly:
  // Wait: phase in [-PI, PI], lyap in [-10, 10]. Pack lyap as float in A? Or use phase = atan in Pass 1?
  // Let's pack R=smoothIter, G=minTrap, B=stripeAvg, A = floor(clamp((lyapAvg + 4.0) * 0.1, 0.0, 0.999) * 4096.0) * 16.0 + (finalPhase + 3.14159265)
  float lyapNorm = clamp((lyapAvg + 4.0) * 0.125, 0.0, 0.999);
  float phasePos = (finalPhase + PI) / (2.0 * PI); // [0, 1]
  float packedA = floor(lyapNorm * 2048.0) + clamp(phasePos, 0.0, 0.999);

  fragOut = vec4(smoothIter, minTrap, stripeAvg, packedA);
}
`;
}

export function buildDF64Shader() {
  return `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragOut;

uniform vec2 uResolution;
uniform vec2 uCenterHi;
uniform vec2 uCenterLo;
uniform float uScale;
uniform float uZero; // always 0.0, guards Dekker splitting against contraction
uniform int uMaxIter;
uniform float uBailout2;
uniform int uFormula;
uniform int uMorphTarget;
uniform float uMorphLambda;
uniform float uPower;
uniform int uJuliaMode;
uniform vec2 uJuliaCHi;
uniform vec2 uJuliaCLo;

${COMPLEX_MATH_GLSL}
${WARP_AND_TRAP_GLSL}

// Dekker-Knuth Double-Float (vec2: x=hi, y=lo)
vec2 dfTwoSum(float a, float b) {
  float s = a + b + uZero;
  float v = s - a + uZero;
  float e = (a - (s - v + uZero)) + (b - v);
  return vec2(s, e);
}

vec2 dfQuickTwoSum(float a, float b) {
  float s = a + b + uZero;
  float e = b - (s - a + uZero);
  return vec2(s, e);
}

vec2 dfAdd(vec2 a, vec2 b) {
  vec2 s = dfTwoSum(a.x, b.x);
  vec2 t = dfTwoSum(a.y, b.y);
  s.y += t.x;
  s = dfQuickTwoSum(s.x, s.y);
  s.y += t.y;
  return dfQuickTwoSum(s.x, s.y);
}

vec2 dfSub(vec2 a, vec2 b) {
  return dfAdd(a, -b);
}

vec2 dfTwoProd(float a, float b) {
  float p = a * b;
  const float SPLIT = 4097.0;
  float ca = SPLIT * a;
  float ah = ca - (ca - a + uZero);
  float al = a - ah + uZero;
  float cb = SPLIT * b;
  float bh = cb - (cb - b + uZero);
  float bl = b - bh + uZero;
  float err = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
  return vec2(p, err);
}

vec2 dfMul(vec2 a, vec2 b) {
  vec2 p = dfTwoProd(a.x, b.x);
  p.y += a.x * b.y + a.y * b.x;
  return dfQuickTwoSum(p.x, p.y);
}

vec2 dfAbs(vec2 a) {
  return (a.x < 0.0 || (a.x == 0.0 && a.y < 0.0)) ? -a : a;
}

void dfEvalFormula(
  int fid,
  vec2 zx, vec2 zy,
  vec2 cx, vec2 cy,
  vec2 pzx, vec2 pzy,
  out vec2 nx, out vec2 ny
) {
  if (fid == 1) {
    vec2 ax = dfAbs(zx);
    vec2 ay = dfAbs(zy);
    nx = dfAdd(dfSub(dfMul(ax, ax), dfMul(ay, ay)), cx);
    vec2 xy = dfMul(ax, ay);
    ny = dfAdd(vec2(xy.x * 2.0, xy.y * 2.0), cy);
    return;
  }
  if (fid == 2) {
    nx = dfAdd(dfSub(dfMul(zx, zx), dfMul(zy, zy)), cx);
    vec2 xy = dfMul(zx, zy);
    ny = dfAdd(vec2(-xy.x * 2.0, -xy.y * 2.0), cy);
    return;
  }
  if (fid == 3) {
    vec2 diff = dfSub(dfMul(zx, zx), dfMul(zy, zy));
    nx = dfAdd(dfAbs(diff), cx);
    vec2 xy = dfMul(zx, zy);
    ny = dfAdd(vec2(xy.x * 2.0, xy.y * 2.0), cy);
    return;
  }
  if (fid == 4) {
    vec2 diff = dfSub(dfMul(zx, zx), dfMul(zy, zy));
    nx = dfAdd(dfAbs(diff), cx);
    vec2 xy = dfMul(zx, zy);
    ny = dfAdd(dfAbs(vec2(xy.x * 2.0, xy.y * 2.0)), cy);
    return;
  }
  if (fid == 5) {
    // Integer/real multibrot in DF for integer powers, fallback to float+DF offset
    int ip = int(round(uPower));
    if (abs(uPower - float(ip)) < 0.01 && ip >= 2 && ip <= 6) {
      vec2 rx = vec2(1.0, 0.0);
      vec2 ry = vec2(0.0, 0.0);
      for (int k = 0; k < 6; k++) {
        if (k >= ip) break;
        vec2 tx = dfSub(dfMul(rx, zx), dfMul(ry, zy));
        vec2 ty = dfAdd(dfMul(rx, zy), dfMul(ry, zx));
        rx = tx;
        ry = ty;
      }
      nx = dfAdd(rx, cx);
      ny = dfAdd(ry, cy);
      return;
    }
    vec2 r = cpow_real(vec2(zx.x, zy.x), uPower);
    nx = dfAdd(vec2(r.x, 0.0), cx);
    ny = dfAdd(vec2(r.y, 0.0), cy);
    return;
  }
  if (fid == 6) {
    nx = dfAdd(dfSub(dfMul(zx, zx), dfMul(zy, zy)), dfAdd(cx, dfMul(vec2(-0.5, 0.0), pzx)));
    vec2 xy = dfMul(zx, zy);
    ny = dfAdd(vec2(xy.x * 2.0, xy.y * 2.0), dfAdd(cy, dfMul(vec2(-0.5, 0.0), pzy)));
    return;
  }
  if (fid == 7) {
    vec2 zf = vec2(zx.x, zy.x);
    vec2 z2 = cmul(zf, zf);
    vec2 z3 = cmul(z2, zf) - vec2(1.0, 0.0);
    vec2 stepV = -cdiv(z3, 3.0 * z2);
    nx = dfAdd(zx, dfAdd(vec2(stepV.x, 0.0), cx));
    ny = dfAdd(zy, dfAdd(vec2(stepV.y, 0.0), cy));
    return;
  }
  // Mandelbrot default (fid == 0)
  nx = dfAdd(dfSub(dfMul(zx, zx), dfMul(zy, zy)), cx);
  vec2 xy = dfMul(zx, zy);
  ny = dfAdd(vec2(xy.x * 2.0, xy.y * 2.0), cy);
}

void main() {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 screen = (vUv * 2.0 - 1.0) * vec2(aspect, 1.0);
  float sphereMask = 1.0;
  vec2 warped = applyWarp(screen, sphereMask);
  if (sphereMask <= 0.0) {
    fragOut = vec4(-2.0, 0.0, 0.0, 0.0);
    return;
  }

  vec2 coordX = dfAdd(vec2(uCenterHi.x, uCenterLo.x), dfTwoProd(warped.x, uScale));
  vec2 coordY = dfAdd(vec2(uCenterHi.y, uCenterLo.y), dfTwoProd(warped.y, uScale));

  vec2 zx = (uJuliaMode == 1) ? coordX : (uFormula == 7 ? vec2(1.0, 0.0) : vec2(0.0));
  vec2 zy = (uJuliaMode == 1) ? coordY : vec2(0.0);
  vec2 cx = (uJuliaMode == 1) ? vec2(uJuliaCHi.x, uJuliaCLo.x) : coordX;
  vec2 cy = (uJuliaMode == 1) ? vec2(uJuliaCHi.y, uJuliaCLo.y) : coordY;
  vec2 pzx = vec2(0.0);
  vec2 pzy = vec2(0.0);

  float minTrap = 1000.0;
  float stripeSum = 0.0;
  float stripePrev = 0.0;
  float lyapSum = 0.0;
  float smoothIter = -1.0;
  float finalPhase = 0.0;
  int escapedAt = -1;

  for (int i = 0; i < 4096; i++) {
    if (i >= uMaxIter) break;

    vec2 zf = vec2(zx.x, zy.x);
    float r2 = dot(zf, zf);

    if (i > 0) {
      if (uTrapMode > 0) {
        minTrap = min(minTrap, evalTrap(zf));
      }
      float s = 0.5 * sin(uStripeFreq * atan(zf.y, zf.x)) + 0.5;
      stripePrev = stripeSum;
      stripeSum += s;
      float r = max(sqrt(r2), 1e-8);
      float d = (uFormula == 5) ? max(1e-8, uPower * pow(r, uPower - 1.0)) : max(1e-8, 2.0 * r);
      lyapSum += log(d);
    }

    if (r2 > uBailout2) {
      escapedAt = i;
      float logZn = 0.5 * log(r2);
      float deg = (uFormula == 5) ? max(1.5, uPower) : 2.0;
      float nu = log(max(logZn / log(deg), 1e-12)) / log(deg);
      smoothIter = float(i) + 1.0 - clamp(nu, 0.0, 1.0);
      finalPhase = atan(zf.y, zf.x);
      if (i > 1) {
        float frac = clamp(1.0 - nu, 0.0, 1.0);
        float avgCurr = stripeSum / float(i);
        float avgPrev = stripePrev / float(max(1, i - 1));
        stripeSum = mix(avgPrev, avgCurr, frac) * float(i);
      }
      break;
    }

    vec2 nx, ny;
    dfEvalFormula(uFormula, zx, zy, cx, cy, pzx, pzy, nx, ny);
    if (uMorphLambda > 0.001 && uMorphTarget != uFormula) {
      vec2 bx, by;
      dfEvalFormula(uMorphTarget, zx, zy, cx, cy, pzx, pzy, bx, by);
      float lm = uMorphLambda;
      float om = 1.0 - lm;
      nx = dfAdd(dfMul(nx, vec2(om, 0.0)), dfMul(bx, vec2(lm, 0.0)));
      ny = dfAdd(dfMul(ny, vec2(om, 0.0)), dfMul(by, vec2(lm, 0.0)));
    }

    pzx = zx;
    pzy = zy;
    zx = nx;
    zy = ny;
  }

  float count = float(max(1, escapedAt >= 0 ? escapedAt : uMaxIter));
  float stripeAvg = stripeSum / count;
  float lyapAvg = lyapSum / count;
  if (escapedAt < 0) {
    finalPhase = atan(zy.x, zx.x);
    smoothIter = -1.0;
  }

  float lyapNorm = clamp((lyapAvg + 4.0) * 0.125, 0.0, 0.999);
  float phasePos = (finalPhase + PI) / (2.0 * PI);
  float packedA = floor(lyapNorm * 2048.0) + clamp(phasePos, 0.0, 0.999);

  fragOut = vec4(smoothIter, minTrap, stripeAvg, packedA);
}
`;
}

export function buildPerturbShader() {
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragOut;

uniform vec2 uResolution;
uniform sampler2D uRefOrbit;
uniform int uRefLen;
uniform vec3 uRefOffset; // (mx, my, exp): center - refCoord ≈ (mx, my) * 2^exp
uniform float uScaleM;   // half-height mantissa in [0.5, 1.0)
uniform float uScaleE;   // half-height power of 2
uniform int uMaxIter;
uniform float uBailout2;
uniform int uFormula;
uniform float uPower;

${COMPLEX_MATH_GLSL}
${WARP_AND_TRAP_GLSL}

struct FE {
  float m;
  float e;
};

struct FE2 {
  FE x;
  FE y;
};

FE feNorm(float m, float e) {
  if (m == 0.0) return FE(0.0, 0.0);
  float am = abs(m);
  float k = floor(log2(am));
  float s = exp2(-(k + 1.0));
  return FE(m * s, e + k + 1.0);
}

FE feFromFloat(float v) {
  return feNorm(v, 0.0);
}

FE feNeg(FE a) {
  return FE(-a.m, a.e);
}

FE feAbs(FE a) {
  return FE(abs(a.m), a.e);
}

FE feMul2(FE a) {
  if (a.m == 0.0) return a;
  return FE(a.m, a.e + 1.0);
}

FE feAdd(FE a, FE b) {
  if (a.m == 0.0) return b;
  if (b.m == 0.0) return a;
  if (a.e < b.e) {
    FE t = a;
    a = b;
    b = t;
  }
  float diff = a.e - b.e;
  if (diff > 26.0) return a;
  return feNorm(a.m + b.m * exp2(-diff), a.e);
}

FE feSub(FE a, FE b) {
  return feAdd(a, FE(-b.m, b.e));
}

FE feMul(FE a, FE b) {
  if (a.m == 0.0 || b.m == 0.0) return FE(0.0, 0.0);
  return feNorm(a.m * b.m, a.e + b.e);
}

FE2 fe2Add(FE2 a, FE2 b) {
  return FE2(feAdd(a.x, b.x), feAdd(a.y, b.y));
}

FE2 fe2Sub(FE2 a, FE2 b) {
  return FE2(feSub(a.x, b.x), feSub(a.y, b.y));
}

FE2 fe2CMul(FE2 a, FE2 b) {
  return FE2(
    feSub(feMul(a.x, b.x), feMul(a.y, b.y)),
    feAdd(feMul(a.x, b.y), feMul(a.y, b.x))
  );
}

FE2 fe2Scale(FE2 a, float k) {
  FE fk = feFromFloat(k);
  return FE2(feMul(a.x, fk), feMul(a.y, fk));
}

// Exact |X + dx| - |X| without catastrophic cancellation
FE feDiffAbs(FE X, FE dx) {
  FE sum = feAdd(X, dx);
  if (X.m >= 0.0 && sum.m >= 0.0) return dx;
  if (X.m < 0.0 && sum.m < 0.0) return feNeg(dx);
  if (X.m >= 0.0) return feNeg(feAdd(feMul2(X), dx));
  return feAdd(feMul2(X), dx);
}

float feLog2Mag2(FE2 v) {
  float ax = (v.x.m == 0.0) ? -1e9 : 2.0 * (v.x.e + log2(abs(v.x.m)));
  float ay = (v.y.m == 0.0) ? -1e9 : 2.0 * (v.y.e + log2(abs(v.y.m)));
  if (ax < -1e8 && ay < -1e8) return -1e9;
  float hi = max(ax, ay);
  float lo = min(ax, ay);
  float diff = lo - hi;
  if (diff < -40.0) return hi;
  return hi + log2(1.0 + exp2(diff));
}

vec2 feToVec2(FE2 v) {
  float vx = (v.x.m == 0.0 || v.x.e < -120.0) ? 0.0 : (v.x.e > 120.0 ? sign(v.x.m) * 1e30 : v.x.m * exp2(v.x.e));
  float vy = (v.y.m == 0.0 || v.y.e < -120.0) ? 0.0 : (v.y.e > 120.0 ? sign(v.y.m) * 1e30 : v.y.m * exp2(v.y.e));
  return vec2(vx, vy);
}

FE2 fetchRef(int idx) {
  vec4 t = texelFetch(uRefOrbit, ivec2(idx & 2047, idx >> 11), 0);
  return FE2(FE(t.r, t.g), FE(t.b, t.a));
}

FE2 perturbStep(int fid, FE2 Z, FE2 dz, FE2 dc) {
  if (fid == 1) {
    // Burning Ship: (|X+dx| + i|Y+dy|)^2 - (|X| + i|Y|)^2 + dc
    FE ax = feAbs(Z.x);
    FE ay = feAbs(Z.y);
    FE dax = feDiffAbs(Z.x, dz.x);
    FE day = feDiffAbs(Z.y, dz.y);
    FE termX = feMul(dax, feAdd(feMul2(ax), dax));
    FE termY = feMul(day, feAdd(feMul2(ay), day));
    FE nRe = feAdd(feSub(termX, termY), dc.x);
    FE cross = feAdd(feMul(ax, day), feAdd(feMul(ay, dax), feMul(dax, day)));
    FE nIm = feAdd(feMul2(cross), dc.y);
    return FE2(nRe, nIm);
  }
  if (fid == 2) {
    // Tricorn: conj(Z + dz)^2 - conj(Z)^2 + dc
    FE twoZx = feMul2(Z.x);
    FE twoZy = feMul2(Z.y);
    FE nRe = feAdd(feSub(feMul(feAdd(twoZx, dz.x), dz.x), feMul(feAdd(twoZy, dz.y), dz.y)), dc.x);
    FE nIm = feAdd(feNeg(feMul2(feAdd(feMul(Z.x, dz.y), feAdd(feMul(Z.y, dz.x), feMul(dz.x, dz.y))))), dc.y);
    return FE2(nRe, nIm);
  }
  if (fid == 3) {
    // Celtic: |Re(z^2)| + i Im(z^2) + c
    FE U = feSub(feMul(Z.x, Z.x), feMul(Z.y, Z.y));
    FE dU = feSub(feMul(feAdd(feMul2(Z.x), dz.x), dz.x), feMul(feAdd(feMul2(Z.y), dz.y), dz.y));
    FE nRe = feAdd(feDiffAbs(U, dU), dc.x);
    FE nIm = feAdd(feMul2(feAdd(feMul(Z.x, dz.y), feAdd(feMul(Z.y, dz.x), feMul(dz.x, dz.y)))), dc.y);
    return FE2(nRe, nIm);
  }
  if (fid == 4) {
    // Buffalo: |Re(z^2)| + i |Im(z^2)| + c
    FE U = feSub(feMul(Z.x, Z.x), feMul(Z.y, Z.y));
    FE dU = feSub(feMul(feAdd(feMul2(Z.x), dz.x), dz.x), feMul(feAdd(feMul2(Z.y), dz.y), dz.y));
    FE V = feMul2(feMul(Z.x, Z.y));
    FE dV = feMul2(feAdd(feMul(Z.x, dz.y), feAdd(feMul(Z.y, dz.x), feMul(dz.x, dz.y))));
    return FE2(feAdd(feDiffAbs(U, dU), dc.x), feAdd(feDiffAbs(V, dV), dc.y));
  }
  if (fid == 5) {
    int d = int(clamp(round(uPower), 2.0, 6.0));
    if (d == 3) {
      // dz * (3*Z^2 + 3*Z*dz + dz^2) + dc
      FE2 Z2 = fe2CMul(Z, Z);
      FE2 Zdz = fe2CMul(Z, dz);
      FE2 dz2 = fe2CMul(dz, dz);
      FE2 factor = fe2Add(fe2Scale(Z2, 3.0), fe2Add(fe2Scale(Zdz, 3.0), dz2));
      return fe2Add(fe2CMul(dz, factor), dc);
    }
    if (d == 4) {
      // dz * (4*Z^3 + 6*Z^2*dz + 4*Z*dz^2 + dz^3) + dc
      FE2 Z2 = fe2CMul(Z, Z);
      FE2 Z3 = fe2CMul(Z2, Z);
      FE2 dz2 = fe2CMul(dz, dz);
      FE2 dz3 = fe2CMul(dz2, dz);
      FE2 factor = fe2Add(
        fe2Add(fe2Scale(Z3, 4.0), fe2Scale(fe2CMul(Z2, dz), 6.0)),
        fe2Add(fe2Scale(fe2CMul(Z, dz2), 4.0), dz3)
      );
      return fe2Add(fe2CMul(dz, factor), dc);
    }
    if (d == 5) {
      FE2 Z2 = fe2CMul(Z, Z);
      FE2 Z3 = fe2CMul(Z2, Z);
      FE2 Z4 = fe2CMul(Z2, Z2);
      FE2 dz2 = fe2CMul(dz, dz);
      FE2 dz3 = fe2CMul(dz2, dz);
      FE2 dz4 = fe2CMul(dz2, dz2);
      FE2 factor = fe2Add(
        fe2Add(fe2Scale(Z4, 5.0), fe2Scale(fe2CMul(Z3, dz), 10.0)),
        fe2Add(
          fe2Scale(fe2CMul(Z2, dz2), 10.0),
          fe2Add(fe2Scale(fe2CMul(Z, dz3), 5.0), dz4)
        )
      );
      return fe2Add(fe2CMul(dz, factor), dc);
    }
    if (d == 6) {
      // Fallback via (Z + dz)^6 - Z^6 via two cubics: A^6 - B^6 = (A^3 - B^3)(A^3 + B^3)
      FE2 Z2 = fe2CMul(Z, Z);
      FE2 Zdz = fe2CMul(Z, dz);
      FE2 dz2 = fe2CMul(dz, dz);
      FE2 dZ3 = fe2CMul(dz, fe2Add(fe2Scale(Z2, 3.0), fe2Add(fe2Scale(Zdz, 3.0), dz2)));
      FE2 Z3 = fe2CMul(Z2, Z);
      FE2 sumZ3 = fe2Add(fe2Scale(Z3, 2.0), dZ3);
      return fe2Add(fe2CMul(dZ3, sumZ3), dc);
    }
  }
  // Default Mandelbrot: (2*Z + dz)*dz + dc
  FE2 twoZ = FE2(feMul2(Z.x), feMul2(Z.y));
  return fe2Add(fe2CMul(fe2Add(twoZ, dz), dz), dc);
}

void main() {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 screen = (vUv * 2.0 - 1.0) * vec2(aspect, 1.0);
  float sphereMask = 1.0;
  vec2 warped = applyWarp(screen, sphereMask);
  if (sphereMask <= 0.0) {
    fragOut = vec4(-2.0, 0.0, 0.0, 0.0);
    return;
  }

  // dc = (center - refCoord) + warped * scale
  FE2 refOff = FE2(feNorm(uRefOffset.x, uRefOffset.z), feNorm(uRefOffset.y, uRefOffset.z));
  FE2 pixOff = FE2(feNorm(warped.x * uScaleM, uScaleE), feNorm(warped.y * uScaleM, uScaleE));
  FE2 dc = fe2Add(refOff, pixOff);

  FE2 dz = FE2(FE(0.0, 0.0), FE(0.0, 0.0));
  int refIdx = 0;

  float minTrap = 1000.0;
  float stripeSum = 0.0;
  float stripePrev = 0.0;
  float lyapSum = 0.0;
  float smoothIter = -1.0;
  float finalPhase = 0.0;
  int escapedAt = -1;
  float log2Bailout = log2(max(4.0, uBailout2));

  for (int i = 0; i < 4096; i++) {
    if (i >= uMaxIter) break;

    FE2 Z = fetchRef(refIdx);
    FE2 zFull = fe2Add(Z, dz);

    float log2R2 = feLog2Mag2(zFull);
    vec2 zCurr = feToVec2(zFull);

    if (i > 0) {
      if (uTrapMode > 0) {
        minTrap = min(minTrap, evalTrap(zCurr));
      }
      float s = 0.5 * sin(uStripeFreq * atan(zCurr.y, zCurr.x)) + 0.5;
      stripePrev = stripeSum;
      stripeSum += s;
      float r = max(exp2(0.5 * log2R2), 1e-8);
      float d = (uFormula == 5) ? max(1e-8, uPower * pow(r, uPower - 1.0)) : max(1e-8, 2.0 * r);
      lyapSum += log(d);
    }

    if (log2R2 > log2Bailout) {
      escapedAt = i;
      float logZn = 0.5 * log2R2 * 0.69314718056;
      float deg = (uFormula == 5) ? max(1.5, uPower) : 2.0;
      float nu = log(max(logZn / log(deg), 1e-12)) / log(deg);
      smoothIter = float(i) + 1.0 - clamp(nu, 0.0, 1.0);
      finalPhase = atan(zCurr.y, zCurr.x);
      if (i > 1) {
        float frac = clamp(1.0 - nu, 0.0, 1.0);
        float avgCurr = stripeSum / float(i);
        float avgPrev = stripePrev / float(max(1, i - 1));
        stripeSum = mix(avgPrev, avgCurr, frac) * float(i);
      }
      break;
    }

    // Zhuoran single-pass rebasing when |zFull| < |dz| or ref orbit ends
    if (refIdx >= uRefLen - 1 || log2R2 < feLog2Mag2(dz)) {
      dz = zFull;
      refIdx = 0;
      Z = fetchRef(0);
    }

    dz = perturbStep(uFormula, Z, dz, dc);
    refIdx++;
  }

  float count = float(max(1, escapedAt >= 0 ? escapedAt : uMaxIter));
  float stripeAvg = stripeSum / count;
  float lyapAvg = lyapSum / count;
  if (escapedAt < 0) {
    FE2 Zend = fetchRef(min(refIdx, uRefLen - 1));
    vec2 zEnd = feToVec2(fe2Add(Zend, dz));
    finalPhase = atan(zEnd.y, zEnd.x);
    smoothIter = -1.0;
  }

  float lyapNorm = clamp((lyapAvg + 4.0) * 0.125, 0.0, 0.999);
  float phasePos = (finalPhase + PI) / (2.0 * PI);
  float packedA = floor(lyapNorm * 2048.0) + clamp(phasePos, 0.0, 0.999);

  fragOut = vec4(smoothIter, minTrap, stripeAvg, packedA);
}
`;
}

export function buildDisplayShader() {
  return `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uFieldTex;
uniform vec2 uResolution;

// Side A Settings
uniform int uShadingA;
uniform vec3 uPalA_a;
uniform vec3 uPalA_b;
uniform vec3 uPalA_c;
uniform vec3 uPalA_d;
uniform float uPalOffsetA;
uniform float uPalScaleA;
uniform float uReliefA;
uniform float uSpecularA;
uniform float uLightAzA;
uniform float uLightElA;
uniform int uInteriorMode;

// Side B Settings (Dual-Reality Split Curtain)
uniform int uSplitEnabled;
uniform float uSplitX;
uniform int uShadingB;
uniform vec3 uPalB_a;
uniform vec3 uPalB_b;
uniform vec3 uPalB_c;
uniform vec3 uPalB_d;
uniform float uPalOffsetB;
uniform float uPalScaleB;
uniform float uReliefB;
uniform float uSpecularB;
uniform float uLightAzB;
uniform float uLightElB;

const float PI = 3.14159265358979323846;

vec3 iqPalette(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  return clamp(a + b * cos(6.28318530718 * (c * t + d)), 0.0, 1.0);
}

float unpackLyap(float packedA) {
  float k = floor(packedA) / 2048.0;
  return k * 8.0 - 4.0;
}

float unpackPhase(float packedA) {
  return fract(packedA) * 2.0 * PI - PI;
}

float heightMetric(vec4 data, int shadingMode, float palScale) {
  if (data.r < -1.5) return 0.0; // outside sphere
  if (data.r < 0.0) {
    // Interior height gently sculpted by trap/stripe
    return 0.15 * exp(-2.0 * data.g) + 0.05 * data.b;
  }
  if (shadingMode == 1) {
    return exp(-3.5 * data.g) * 2.0;
  }
  if (shadingMode == 2) {
    return log(1.0 + data.r) * 0.45 + data.b * 0.85;
  }
  if (shadingMode == 3) {
    return log(1.0 + data.r) * 0.4 + 0.25 * sin(unpackPhase(data.a));
  }
  if (shadingMode == 4) {
    return clamp((unpackLyap(data.a) + 1.5) * 0.4, 0.0, 2.5);
  }
  if (shadingMode == 5) {
    return log(1.0 + data.r * 0.15) * 0.8 + exp(-4.0 * data.g) * 1.4;
  }
  return log(1.0 + data.r * 0.12 * palScale);
}

vec3 shadeSide(
  vec2 uv,
  vec2 texel,
  int shadingMode,
  vec3 pa, vec3 pb, vec3 pc, vec3 pd,
  float palOffset,
  float palScale,
  float relief,
  float specStr,
  float az,
  float el
) {
  vec4 dC = texture(uFieldTex, uv);

  // Outside Riemann sphere -> deep starfield backdrop
  if (dC.r < -1.5) {
    vec2 p = uv - 0.5;
    float r = length(p);
    float star = pow(fract(sin(dot(floor(uv * uResolution * 0.5), vec2(12.9898, 78.233))) * 43758.5453), 26.0);
    vec3 halo = vec3(0.06, 0.14, 0.28) * exp(-18.0 * max(0.0, r - 0.42));
    return vec3(0.015, 0.02, 0.04) + halo + vec3(0.75, 0.85, 1.0) * star;
  }

  float t = 0.0;
  vec3 baseCol = vec3(0.0);

  if (dC.r < 0.0) {
    // Interior point
    if (uInteriorMode == 0) {
      baseCol = vec3(0.015, 0.018, 0.03);
    } else if (uInteriorMode == 1) {
      float trapGlow = exp(-4.0 * dC.g);
      baseCol = mix(vec3(0.015, 0.02, 0.035), iqPalette(trapGlow + palOffset, pa, pb, pc, pd), 0.78);
    } else {
      float ly = clamp((unpackLyap(dC.a) + 3.0) * 0.25, 0.0, 1.0);
      baseCol = iqPalette(ly + palOffset, pa, pb, pc, pd) * 0.45;
    }
  } else {
    if (shadingMode == 0) {
      t = log(1.0 + dC.r) * 0.28 * palScale + palOffset;
      baseCol = iqPalette(t, pa, pb, pc, pd);
    } else if (shadingMode == 1) {
      float trapVal = exp(-3.5 * dC.g);
      t = trapVal * 1.3 * palScale + palOffset;
      baseCol = iqPalette(t, pa, pb, pc, pd) * (0.25 + 0.95 * trapVal);
    } else if (shadingMode == 2) {
      t = log(1.0 + dC.r) * 0.22 * palScale + dC.b * 0.45 + palOffset;
      baseCol = iqPalette(t, pa, pb, pc, pd) * (0.65 + 0.55 * dC.b);
    } else if (shadingMode == 3) {
      float phaseNorm = (unpackPhase(dC.a) + PI) / (2.0 * PI);
      t = phaseNorm * palScale + palOffset;
      float band = 0.65 + 0.35 * sin(log(1.0 + dC.r) * 3.0);
      baseCol = iqPalette(t, pa, pb, pc, pd) * band;
    } else if (shadingMode == 4) {
      float ly = clamp((unpackLyap(dC.a) + 1.0) * 0.35, 0.0, 1.5);
      t = ly * palScale + palOffset;
      baseCol = iqPalette(t, pa, pb, pc, pd);
    } else {
      // Hybrid Trap + Smooth + Stripe
      float trapVal = exp(-4.5 * dC.g);
      t = log(1.0 + dC.r) * 0.25 * palScale + trapVal * 0.65 + palOffset;
      baseCol = iqPalette(t, pa, pb, pc, pd) * (0.7 + 0.4 * dC.b) + vec3(0.35, 0.45, 0.6) * trapVal * 0.45;
    }
  }

  // 3D Surface Relief via central-difference heightfield normals
  if (relief > 0.005) {
    float hL = heightMetric(texture(uFieldTex, uv - vec2(texel.x, 0.0)), shadingMode, palScale);
    float hR = heightMetric(texture(uFieldTex, uv + vec2(texel.x, 0.0)), shadingMode, palScale);
    float hD = heightMetric(texture(uFieldTex, uv - vec2(0.0, texel.y)), shadingMode, palScale);
    float hU = heightMetric(texture(uFieldTex, uv + vec2(0.0, texel.y)), shadingMode, palScale);

    float slopeScale = relief * 3.2;
    vec3 N = normalize(vec3((hL - hR) * slopeScale, (hD - hU) * slopeScale, 1.0));
    vec3 L = normalize(vec3(cos(el) * cos(az), cos(el) * sin(az), max(0.12, sin(el))));
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 H = normalize(L + V);

    float diff = max(dot(N, L), 0.0);
    float spec = pow(max(dot(N, H), 0.0), 36.0) * specStr;
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.28 * relief;
    float ao = clamp(1.0 - 0.18 * (abs(hL - hR) + abs(hD - hU)) * relief, 0.45, 1.0);

    vec3 lit = baseCol * (0.32 + 0.88 * diff) * ao + vec3(1.0, 0.96, 0.9) * spec + iqPalette(t + 0.35, pa, pb, pc, pd) * fresnel;
    return clamp(lit, 0.0, 1.0);
  }

  return clamp(baseCol, 0.0, 1.0);
}

void main() {
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));

  if (uSplitEnabled == 1 && vUv.x > uSplitX) {
    vec3 colB = shadeSide(
      vUv, texel, uShadingB,
      uPalB_a, uPalB_b, uPalB_c, uPalB_d,
      uPalOffsetB, uPalScaleB, uReliefB, uSpecularB, uLightAzB, uLightElB
    );
    // Crisp glowing split divider
    float dist = abs(vUv.x - uSplitX) * uResolution.x;
    if (dist < 1.5) {
      colB = mix(colB, vec3(0.45, 0.92, 1.0), 0.9);
    }
    fragColor = vec4(colB, 1.0);
    return;
  }

  vec3 colA = shadeSide(
    vUv, texel, uShadingA,
    uPalA_a, uPalA_b, uPalA_c, uPalA_d,
    uPalOffsetA, uPalScaleA, uReliefA, uSpecularA, uLightAzA, uLightElA
  );

  if (uSplitEnabled == 1) {
    float dist = abs(vUv.x - uSplitX) * uResolution.x;
    if (dist < 1.5) {
      colA = mix(colA, vec3(0.45, 0.92, 1.0), 0.9);
    }
  }

  fragColor = vec4(colA, 1.0);
}
`;
}
