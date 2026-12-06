// Arbitrary-precision fixed-point BigInt math, perturbation reference orbit
// generation, and float64 orbit analysis for the Infinite Zoom Fractal Observatory.

const _f64Buf = new ArrayBuffer(8);
const _f64View = new DataView(_f64Buf);

/**
 * Compute required fractional bit-width for a given log2(zoom).
 * Rounded up to multiples of 32 with a 96-bit minimum safety margin.
 */
export function fracBitsForZoom(log2Zoom) {
  const needed = Math.max(0, Number.isFinite(log2Zoom) ? log2Zoom : 0) + 96;
  return Math.max(96, Math.ceil(needed / 32) * 32);
}

/**
 * Convert an IEEE-754 float64 number into fixed-point BigInt scaled by 2^bits.
 * Preserves full 53-bit significand precision for arbitrarily large or tiny scales.
 */
export function floatToFixed(v, bits) {
  if (!Number.isFinite(v) || v === 0) return 0n;
  _f64View.setFloat64(0, v, false);
  const hi = _f64View.getUint32(0, false);
  const lo = _f64View.getUint32(4, false);
  const sign = (hi >>> 31) ? -1n : 1n;
  const expBits = (hi >>> 20) & 0x7ff;
  const mantHi = hi & 0xfffff;
  let mant;
  let exp;
  if (expBits === 0) {
    mant = (BigInt(mantHi) << 32n) | BigInt(lo);
    exp = -1074;
  } else {
    mant = (1n << 52n) | (BigInt(mantHi) << 32n) | BigInt(lo);
    exp = expBits - 1023 - 52;
  }
  const shift = bits + exp;
  const scaled = shift >= 0 ? (mant << BigInt(shift)) : (mant >> BigInt(-shift));
  return sign * scaled;
}

export function bigIntBitLength(n) {
  if (n === 0n) return 0;
  const abs = n < 0n ? -n : n;
  const hex = abs.toString(16);
  const top = parseInt(hex[0], 16);
  return (hex.length - 1) * 4 + (32 - Math.clz32(top));
}

/**
 * Convert signed fixed-point BigInt (value = val / 2^bits) into { m, e }
 * such that value ≈ m * 2^e with |m| in [0.5, 1.0) (or { m: 0, e: 0 } if 0).
 */
export function bigIntToFloatExp(val, bits) {
  if (val === 0n) return { m: 0, e: 0 };
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const bitLen = bigIntBitLength(abs);
  const shift = bitLen - 53;
  const top53 = shift >= 0 ? Number(abs >> BigInt(shift)) : Number(abs << BigInt(-shift));
  const m = (neg ? -top53 : top53) * 1.1102230246251565e-16; // 2^-53
  return { m, e: bitLen - bits };
}

/**
 * Create a BigCoord { re, im, bits } from float64 numbers.
 */
export function fromFloat(re, im, bits = 96) {
  return {
    re: floatToFixed(re, bits),
    im: floatToFixed(im, bits),
    bits,
  };
}

/**
 * Convert a BigCoord back to float64 { re, im }.
 */
export function toFloat(coord) {
  const fx = bigIntToFloatExp(coord.re, coord.bits);
  const fy = bigIntToFloatExp(coord.im, coord.bits);
  return {
    re: fx.m === 0 ? 0 : fx.m * Math.pow(2, fx.e),
    im: fy.m === 0 ? 0 : fy.m * Math.pow(2, fy.e),
  };
}

/**
 * Rescale a BigCoord to a new fractional bit-width.
 */
export function rescaleBits(coord, newBits) {
  if (coord.bits === newBits) return coord;
  const diff = newBits - coord.bits;
  if (diff > 0) {
    const s = BigInt(diff);
    return { re: coord.re << s, im: coord.im << s, bits: newBits };
  }
  const s = BigInt(-diff);
  return { re: coord.re >> s, im: coord.im >> s, bits: newBits };
}

function addScaledFixed(fixedVal, bits, d, log2Scale) {
  if (!Number.isFinite(d) || d === 0) return fixedVal;
  const k = Math.floor(log2Scale);
  const frac = log2Scale - k;
  const scaledD = d * Math.pow(2, frac);
  return fixedVal + floatToFixed(scaledD, bits + k);
}

/**
 * Add (dx, dy) * 2^log2Scale to coord without float64 underflow even at 10^300+ zoom.
 */
export function addFloatOffset(coord, dx, dy, log2Scale) {
  return {
    re: addScaledFixed(coord.re, coord.bits, dx, log2Scale),
    im: addScaledFixed(coord.im, coord.bits, dy, log2Scale),
    bits: coord.bits,
  };
}

/**
 * Compute (a - b) as { mx, my, exp } where (a - b) ≈ (mx, my) * 2^exp.
 * Preserves relative scale without float64 underflow at arbitrary zoom.
 */
export function subToFloatExp(a, b) {
  const maxBits = Math.max(a.bits, b.bits);
  const ca = a.bits === maxBits ? a : rescaleBits(a, maxBits);
  const cb = b.bits === maxBits ? b : rescaleBits(b, maxBits);
  const dx = ca.re - cb.re;
  const dy = ca.im - cb.im;
  const fx = bigIntToFloatExp(dx, maxBits);
  const fy = bigIntToFloatExp(dy, maxBits);
  if (fx.m === 0 && fy.m === 0) return { mx: 0, my: 0, exp: 0 };
  const exp = fx.m === 0 ? fy.e : (fy.m === 0 ? fx.e : Math.max(fx.e, fy.e));
  return {
    mx: fx.m === 0 ? 0 : fx.m * Math.pow(2, fx.e - exp),
    my: fy.m === 0 ? 0 : fy.m * Math.pow(2, fy.e - exp),
    exp,
  };
}

/**
 * Interpolate linearly between two BigCoords with t in [0, 1].
 */
export function lerpBigCoord(a, b, t) {
  const maxBits = Math.max(a.bits, b.bits);
  const ca = rescaleBits(a, maxBits);
  const cb = rescaleBits(b, maxBits);
  const scale = 1n << 48n;
  const wt = BigInt(Math.round(Math.max(0, Math.min(1, t)) * Number(scale)));
  return {
    re: ca.re + (((cb.re - ca.re) * wt) >> 48n),
    im: ca.im + (((cb.im - ca.im) * wt) >> 48n),
    bits: maxBits,
  };
}

/**
 * Convert signed fixed-point BigInt (val / 2^bits) to an exact decimal string.
 */
export function bigIntToDecimal(val, bits, digits = 65) {
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const bBits = BigInt(bits);
  let intPart = abs >> bBits;
  const mask = (1n << bBits) - 1n;
  const fracPart = abs & mask;

  const pow10 = 10n ** BigInt(digits);
  const half = 1n << (bBits - 1n);
  let decFrac = (fracPart * pow10 + half) >> bBits;
  if (decFrac >= pow10) {
    intPart += 1n;
    decFrac -= pow10;
  }

  let fracStr = decFrac.toString().padStart(digits, '0').replace(/0+$/, '');
  const signStr = (neg && (intPart > 0n || fracStr.length > 0)) ? '-' : '';
  return fracStr.length > 0 ? `${signStr}${intPart}.${fracStr}` : `${signStr}${intPart}`;
}

/**
 * Parse an arbitrary-precision decimal string into fixed-point BigInt scaled by 2^bits.
 */
export function decimalToBigInt(str, bits) {
  const clean = String(str).trim();
  const match = clean.match(/^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/);
  if (!match) {
    throw new Error(`Invalid decimal coordinate: "${str}"`);
  }
  const neg = match[1] === '-';
  const intPart = match[2] || '0';
  const fracPart = match[3] ?? match[4] ?? '';
  const exp = match[5] ? parseInt(match[5], 10) : 0;

  let digits = intPart + fracPart;
  let decShift = exp - fracPart.length;

  let num = BigInt(digits || '0');
  if (num === 0n) return 0n;

  let scaled;
  if (decShift >= 0) {
    scaled = (num * (10n ** BigInt(decShift))) << BigInt(bits);
  } else {
    const den = 10n ** BigInt(-decShift);
    scaled = ((num << BigInt(bits)) + (den >> 1n)) / den;
  }
  return neg ? -scaled : scaled;
}

export function coordToStrings(coord, digits = 70) {
  return {
    re: bigIntToDecimal(coord.re, coord.bits, digits),
    im: bigIntToDecimal(coord.im, coord.bits, digits),
  };
}

export function stringsToCoord(reStr, imStr, bits = 256) {
  return {
    re: decimalToBigInt(reStr, bits),
    im: decimalToBigInt(imStr, bits),
    bits,
  };
}

// --- Arbitrary-Precision Perturbation Reference Orbit ---

function runBigIntOrbit(cr, ci, bits, formulaId, intPower, maxIter, bailout2) {
  const bBits = BigInt(bits);
  const bailoutFixed = BigInt(Math.ceil(bailout2)) << bBits;
  const mul = (a, b) => (a * b) >> bBits;
  const absB = (a) => (a < 0n ? -a : a);

  let zr = 0n;
  let zi = 0n;
  const xs = [];
  const ys = [];
  let escaped = false;

  for (let i = 0; i < maxIter; i++) {
    xs.push(zr);
    ys.push(zi);

    const zr2 = mul(zr, zr);
    const zi2 = mul(zi, zi);
    if (zr2 + zi2 > bailoutFixed) {
      escaped = true;
      break;
    }

    let nzr = 0n;
    let nzi = 0n;

    if (formulaId === 'mandelbrot') {
      nzr = zr2 - zi2 + cr;
      nzi = (mul(zr, zi) << 1n) + ci;
    } else if (formulaId === 'burning_ship') {
      const ax = absB(zr);
      const ay = absB(zi);
      nzr = mul(ax, ax) - mul(ay, ay) + cr;
      nzi = (mul(ax, ay) << 1n) + ci;
    } else if (formulaId === 'tricorn') {
      nzr = zr2 - zi2 + cr;
      nzi = -(mul(zr, zi) << 1n) + ci;
    } else if (formulaId === 'celtic') {
      nzr = absB(zr2 - zi2) + cr;
      nzi = (mul(zr, zi) << 1n) + ci;
    } else if (formulaId === 'buffalo') {
      nzr = absB(zr2 - zi2) + cr;
      nzi = absB(mul(zr, zi) << 1n) + ci;
    } else if (formulaId === 'multibrot') {
      // Binary/repeated integer power z^d + c
      let pr = 1n << bBits;
      let pi = 0n;
      let br = zr;
      let bi = zi;
      let p = intPower;
      while (p > 0) {
        if (p & 1) {
          const tr = mul(pr, br) - mul(pi, bi);
          const ti = mul(pr, bi) + mul(pi, br);
          pr = tr;
          pi = ti;
        }
        p >>= 1;
        if (p > 0) {
          const sr = mul(br, br) - mul(bi, bi);
          const si = mul(br, bi) << 1n;
          br = sr;
          bi = si;
        }
      }
      nzr = pr + cr;
      nzi = pi + ci;
    } else {
      nzr = zr2 - zi2 + cr;
      nzi = (mul(zr, zi) << 1n) + ci;
    }

    zr = nzr;
    zi = nzi;
  }

  return { xs, ys, escaped };
}

/**
 * Compute arbitrary-precision reference orbit Z_0..Z_N for perturbation rendering.
 * Packs each Z_n as [zx_m, zx_e, zy_m, zy_e] in a Float32Array.
 * If the center point escapes early (< 40% of maxIter), probes 4 nearby offsets
 * and chooses the longest-lived reference point.
 */
export function computeReferenceOrbit(
  centerCoord,
  formulaId,
  power = 2,
  maxIter = 500,
  bailout2 = 256,
  halfSpanExp = -32
) {
  const bits = centerCoord.bits;
  const intPower = Math.max(2, Math.min(6, Math.round(power)));

  let bestCoord = centerCoord;
  let best = runBigIntOrbit(centerCoord.re, centerCoord.im, bits, formulaId, intPower, maxIter, bailout2);

  if (best.escaped && best.xs.length < Math.floor(maxIter * 0.4)) {
    const probes = [
      [0.22, 0.14],
      [-0.22, -0.14],
      [-0.14, 0.22],
      [0.14, -0.22],
    ];
    for (const [ox, oy] of probes) {
      const probeCoord = addFloatOffset(centerCoord, ox, oy, halfSpanExp);
      const res = runBigIntOrbit(probeCoord.re, probeCoord.im, bits, formulaId, intPower, maxIter, bailout2);
      if (!res.escaped || res.xs.length > best.xs.length) {
        best = res;
        bestCoord = probeCoord;
        if (!res.escaped) break;
      }
    }
  }

  const len = best.xs.length;
  const orbitData = new Float32Array(len * 4);
  for (let i = 0; i < len; i++) {
    const fx = bigIntToFloatExp(best.xs[i], bits);
    const fy = bigIntToFloatExp(best.ys[i], bits);
    const base = i * 4;
    orbitData[base] = fx.m;
    orbitData[base + 1] = fx.e;
    orbitData[base + 2] = fy.m;
    orbitData[base + 3] = fy.e;
  }

  return {
    orbitData,
    length: len,
    refCoord: bestCoord,
    escaped: best.escaped,
  };
}

// --- Float64 Orbit Analysis (Cobweb Overlay, Periodicity, Lyapunov, Sonification) ---

function stepFormulaFloat(zr, zi, cr, ci, formulaId, power, prevZr, prevZi) {
  if (formulaId === 'burning_ship') {
    const ax = Math.abs(zr);
    const ay = Math.abs(zi);
    return [ax * ax - ay * ay + cr, 2 * ax * ay + ci];
  }
  if (formulaId === 'tricorn') {
    return [zr * zr - zi * zi + cr, -2 * zr * zi + ci];
  }
  if (formulaId === 'celtic') {
    return [Math.abs(zr * zr - zi * zi) + cr, 2 * zr * zi + ci];
  }
  if (formulaId === 'buffalo') {
    return [Math.abs(zr * zr - zi * zi) + cr, Math.abs(2 * zr * zi) + ci];
  }
  if (formulaId === 'multibrot') {
    const r = Math.hypot(zr, zi);
    if (r === 0) return [cr, ci];
    const theta = Math.atan2(zi, zr) * power;
    const rp = Math.pow(r, power);
    return [rp * Math.cos(theta) + cr, rp * Math.sin(theta) + ci];
  }
  if (formulaId === 'phoenix') {
    const p = -0.5;
    return [zr * zr - zi * zi + cr + p * prevZr, 2 * zr * zi + ci + p * prevZi];
  }
  if (formulaId === 'nova') {
    // z - (z^3 - 1) / (3 z^2) + c
    const z2r = zr * zr - zi * zi;
    const z2i = 2 * zr * zi;
    const z3r = z2r * zr - z2i * zi - 1;
    const z3i = z2r * zi + z2i * zr;
    const d3r = 3 * z2r;
    const d3i = 3 * z2i;
    const denom = d3r * d3r + d3i * d3i + 1e-12;
    const qr = (z3r * d3r + z3i * d3i) / denom;
    const qi = (z3i * d3r - z3r * d3i) / denom;
    return [zr - qr + cr, zi - qi + ci];
  }
  // mandelbrot & fallback
  return [zr * zr - zi * zi + cr, 2 * zr * zi + ci];
}

/**
 * Analyze float64 orbit for Cobweb visualization, Periodicity Detection,
 * Lyapunov Exponent estimation, and Fractal Sonification.
 */
export function analyzeOrbit(
  cr,
  ci,
  formulaId = 'mandelbrot',
  power = 2,
  maxIter = 256,
  juliaMode = false,
  jr = 0,
  ji = 0,
  morphTarget = 'mandelbrot',
  morphLambda = 0
) {
  const limit = Math.min(Math.max(16, maxIter), 512);
  let zr = juliaMode ? cr : (formulaId === 'nova' ? 1 : 0);
  let zi = juliaMode ? ci : 0;
  const pCr = juliaMode ? jr : cr;
  const pCi = juliaMode ? ji : ci;
  let prevZr = 0;
  let prevZi = 0;

  const points = [{ x: zr, y: zi }];
  let escaped = false;
  let escapeIter = limit;
  let lyapSum = 0;
  let lyapCount = 0;

  for (let i = 0; i < limit; i++) {
    let [nx, ny] = stepFormulaFloat(zr, zi, pCr, pCi, formulaId, power, prevZr, prevZi);
    if (morphLambda > 0.001 && morphTarget && morphTarget !== formulaId) {
      const [bx, by] = stepFormulaFloat(zr, zi, pCr, pCi, morphTarget, power, prevZr, prevZi);
      nx = nx * (1 - morphLambda) + bx * morphLambda;
      ny = ny * (1 - morphLambda) + by * morphLambda;
    }

    if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
      escaped = true;
      escapeIter = i;
      break;
    }

    const r = Math.hypot(zr, zi);
    const deriv = formulaId === 'multibrot'
      ? Math.max(1e-12, power * Math.pow(Math.max(r, 1e-12), power - 1))
      : Math.max(1e-12, 2 * r);
    lyapSum += Math.log(deriv);
    lyapCount++;

    prevZr = zr;
    prevZi = zi;
    zr = nx;
    zi = ny;
    points.push({ x: zr, y: zi });

    if (zr * zr + zi * zi > 256) {
      escaped = true;
      escapeIter = i + 1;
      break;
    }
  }

  let period = 0;
  let cycleStart = 0;
  if (!escaped && points.length > 8) {
    const endIdx = points.length - 1;
    const endPt = points[endIdx];
    const maxP = Math.min(64, Math.floor(points.length / 2));
    for (let p = 1; p <= maxP; p++) {
      const prevPt = points[endIdx - p];
      if (Math.hypot(endPt.x - prevPt.x, endPt.y - prevPt.y) < 1e-5) {
        period = p;
        cycleStart = Math.max(0, endIdx - p * 2);
        break;
      }
    }
  }

  return {
    points,
    escaped,
    escapeIter,
    period,
    cycleStart,
    lyapunov: lyapCount > 0 ? lyapSum / lyapCount : 0,
  };
}
