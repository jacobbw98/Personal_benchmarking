/**
 * Arbitrary-precision reference orbit & anchor selection for perturbation rendering.
 * Supports 8 built-in escape-time formulas using exact BigInt fixed-point math.
 */

import {
  requiredBits,
  rescale,
  fromNumber,
  toNumber,
  fromDecimal,
  toDecimal,
  mul,
  addOffsetFromScreen,
  zoomToScale,
} from './bigfixed.js';

export { requiredBits, rescale, fromNumber, toNumber, fromDecimal, toDecimal };

export const FORMULA_META = {
  mandelbrot: {
    name: 'Mandelbrot',
    power: 2,
    exprText: 'z² + c',
    defaultCx: -0.5,
    defaultCy: 0,
    defaultZoom: 0,
    supportsPerturbation: true,
  },
  burning_ship: {
    name: 'Burning Ship',
    power: 2,
    exprText: '(|x| + i|y|)² + c',
    defaultCx: -0.45,
    defaultCy: -0.5,
    defaultZoom: -0.3,
    supportsPerturbation: true,
  },
  tricorn: {
    name: 'Tricorn',
    power: 2,
    exprText: 'conj(z)² + c',
    defaultCx: -0.3,
    defaultCy: 0,
    defaultZoom: -0.4,
    supportsPerturbation: true,
  },
  cubic: {
    name: 'Cubic',
    power: 3,
    exprText: 'z³ + c',
    defaultCx: 0,
    defaultCy: 0,
    defaultZoom: -0.2,
    supportsPerturbation: true,
  },
  quartic: {
    name: 'Quartic',
    power: 4,
    exprText: 'z⁴ + c',
    defaultCx: 0,
    defaultCy: 0,
    defaultZoom: -0.2,
    supportsPerturbation: true,
  },
  celtic: {
    name: 'Celtic',
    power: 2,
    exprText: '|x² - y²| + i·2xy + c',
    defaultCx: -0.4,
    defaultCy: 0,
    defaultZoom: -0.2,
    supportsPerturbation: true,
  },
  perp_ship: {
    name: 'Perp. Burning Ship',
    power: 2,
    exprText: '(x - i|y|)² + c',
    defaultCx: -0.5,
    defaultCy: 0,
    defaultZoom: -0.3,
    supportsPerturbation: true,
  },
  phoenix: {
    name: 'Phoenix',
    power: 2,
    exprText: 'z² + c + p·z₋₁',
    defaultCx: 0.25,
    defaultCy: 0,
    defaultZoom: -0.3,
    supportsPerturbation: true,
  },
};

/**
 * Perform one exact BigInt fixed-point iteration step for the given formula.
 * @param {string} formula
 * @param {bigint} zx
 * @param {bigint} zy
 * @param {bigint} cx
 * @param {bigint} cy
 * @param {bigint} px - Previous z real part (used by phoenix)
 * @param {bigint} py - Previous z imag part (used by phoenix)
 * @param {bigint} pBig - Real parameter p in fixed-point (used by phoenix)
 * @param {number} bits
 * @returns {[bigint, bigint]}
 */
export function stepBigFixed(formula, zx, zy, cx, cy, px, py, pBig, bits) {
  const zx2 = mul(zx, zx, bits);
  const zy2 = mul(zy, zy, bits);

  switch (formula) {
    case 'mandelbrot': {
      const nx = zx2 - zy2 + cx;
      const ny = (mul(zx, zy, bits) << 1n) + cy;
      return [nx, ny];
    }
    case 'burning_ship': {
      const ax = zx < 0n ? -zx : zx;
      const ay = zy < 0n ? -zy : zy;
      const nx = zx2 - zy2 + cx;
      const ny = (mul(ax, ay, bits) << 1n) + cy;
      return [nx, ny];
    }
    case 'tricorn': {
      const nx = zx2 - zy2 + cx;
      const ny = -(mul(zx, zy, bits) << 1n) + cy;
      return [nx, ny];
    }
    case 'cubic': {
      const nx = mul(zx, zx2 - 3n * zy2, bits) + cx;
      const ny = mul(zy, 3n * zx2 - zy2, bits) + cy;
      return [nx, ny];
    }
    case 'quartic': {
      const x2 = zx2 - zy2;
      const y2 = mul(zx, zy, bits) << 1n;
      const nx = mul(x2, x2, bits) - mul(y2, y2, bits) + cx;
      const ny = (mul(x2, y2, bits) << 1n) + cy;
      return [nx, ny];
    }
    case 'celtic': {
      const d = zx2 - zy2;
      const nx = (d < 0n ? -d : d) + cx;
      const ny = (mul(zx, zy, bits) << 1n) + cy;
      return [nx, ny];
    }
    case 'perp_ship': {
      const ay = zy < 0n ? -zy : zy;
      const nx = zx2 - zy2 + cx;
      const ny = -(mul(zx, ay, bits) << 1n) + cy;
      return [nx, ny];
    }
    case 'phoenix': {
      const nx = zx2 - zy2 + cx + mul(pBig, px, bits);
      const ny = (mul(zx, zy, bits) << 1n) + cy + mul(pBig, py, bits);
      return [nx, ny];
    }
    default: {
      const nx = zx2 - zy2 + cx;
      const ny = (mul(zx, zy, bits) << 1n) + cy;
      return [nx, ny];
    }
  }
}

/**
 * Compute a packed Float32Array reference orbit [Zx, Zy, Zprev_x, Zprev_y, ...]
 * at arbitrary precision `bits`.
 * @param {object} opts
 * @returns {{ orbitData: Float32Array, orbitLen: number, escaped: boolean, finalIter: number }}
 */
export function computeReferenceOrbit({
  formula = 'mandelbrot',
  cx,
  cy,
  bits,
  maxIter,
  juliaMode = false,
  jx = 0n,
  jy = 0n,
  phoenixP = -0.5,
  bailout = 256,
}) {
  const bailout2 = bailout * bailout;
  const pBig = fromNumber(phoenixP, bits);

  let zx = juliaMode ? cx : 0n;
  let zy = juliaMode ? cy : 0n;
  const cRe = juliaMode ? jx : cx;
  const cIm = juliaMode ? jy : cy;
  let px = 0n;
  let py = 0n;

  const totalSlots = maxIter + 2;
  const orbit = new Float32Array(totalSlots * 4);

  for (let k = 0; k < totalSlots; k++) {
    const fx = toNumber(zx, bits);
    const fy = toNumber(zy, bits);
    const fpx = toNumber(px, bits);
    const fpy = toNumber(py, bits);

    const escapedNow =
      !Number.isFinite(fx) || !Number.isFinite(fy) || fx * fx + fy * fy > bailout2;
    if (escapedNow && k > 0) {
      return {
        orbitData: orbit.slice(0, k * 4),
        orbitLen: k,
        escaped: true,
        finalIter: k,
      };
    }

    const base = k * 4;
    orbit[base] = fx;
    orbit[base + 1] = fy;
    orbit[base + 2] = fpx;
    orbit[base + 3] = fpy;

    if (escapedNow) {
      return {
        orbitData: orbit.slice(0, 4),
        orbitLen: 1,
        escaped: true,
        finalIter: 0,
      };
    }

    if (k === totalSlots - 1) {
      break;
    }

    const [nx, ny] = stepBigFixed(formula, zx, zy, cRe, cIm, px, py, pBig, bits);
    px = zx;
    py = zy;
    zx = nx;
    zy = ny;
  }

  return {
    orbitData: orbit,
    orbitLen: totalSlots,
    escaped: false,
    finalIter: maxIter,
  };
}

/**
 * Probe how many iterations a candidate point survives before escaping.
 * Supports both Parameter Space and Julia Mode.
 */
function probeEscapeIter(
  formula,
  candX,
  candY,
  pBig,
  bits,
  limit,
  juliaMode = false,
  jx = 0n,
  jy = 0n,
  bailout2 = 65536
) {
  let zx = juliaMode ? candX : 0n;
  let zy = juliaMode ? candY : 0n;
  const cx = juliaMode ? jx : candX;
  const cy = juliaMode ? jy : candY;
  let px = 0n;
  let py = 0n;

  for (let k = 0; k < limit; k++) {
    const fx = toNumber(zx, bits);
    const fy = toNumber(zy, bits);
    if (!Number.isFinite(fx) || !Number.isFinite(fy) || fx * fx + fy * fy > bailout2) {
      return k;
    }
    const [nx, ny] = stepBigFixed(formula, zx, zy, cx, cy, px, py, pBig, bits);
    px = zx;
    py = zy;
    zx = nx;
    zy = ny;
  }
  return limit;
}

/**
 * Find the deepest / non-escaping reference anchor inside the current viewport.
 * Priority: center -> GPU hint -> previous anchor -> center-outward 9x9 grid -> 2-stage 5x5 local refinement.
 * Guarded by an 85ms wall-clock budget so deep high-iter frames stay responsive.
 * @param {object} opts
 * @returns {{ rx: bigint, ry: bigint }}
 */
export function findBestAnchor({
  formula = 'mandelbrot',
  cx,
  cy,
  bits,
  log2Zoom,
  aspect = 1,
  maxIter,
  juliaMode = false,
  jx = 0n,
  jy = 0n,
  phoenixP = -0.5,
  hintX = null,
  hintY = null,
  prevRx = null,
  prevRy = null,
}) {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const budgetMs = 85;

  const pBig = fromNumber(phoenixP, bits);
  const scale = zoomToScale(log2Zoom);
  const halfH = scale.mant * Math.pow(2, scale.exp);

  // 1. Check screen center at full maxIter
  let bestIter = probeEscapeIter(formula, cx, cy, pBig, bits, maxIter, juliaMode, jx, jy);
  let bestRx = cx;
  let bestRy = cy;
  if (bestIter >= maxIter) {
    return { rx: bestRx, ry: bestRy };
  }

  // 2. Check GPU-discovered hint if provided
  if (typeof hintX === 'bigint' && typeof hintY === 'bigint') {
    const it = probeEscapeIter(formula, hintX, hintY, pBig, bits, maxIter, juliaMode, jx, jy);
    if (it > bestIter) {
      bestIter = it;
      bestRx = hintX;
      bestRy = hintY;
      if (bestIter >= maxIter) return { rx: bestRx, ry: bestRy };
    }
  }

  // 3. Check previous anchor if within 1.5x viewport
  if (typeof prevRx === 'bigint' && typeof prevRy === 'bigint') {
    const dx = Math.abs(toNumber(prevRx - cx, bits));
    const dy = Math.abs(toNumber(prevRy - cy, bits));
    if (dx <= 1.5 * aspect * halfH && dy <= 1.5 * halfH) {
      const it = probeEscapeIter(formula, prevRx, prevRy, pBig, bits, maxIter, juliaMode, jx, jy);
      if (it > bestIter) {
        bestIter = it;
        bestRx = prevRx;
        bestRy = prevRy;
        if (bestIter >= maxIter) return { rx: bestRx, ry: bestRy };
      }
    }
  }

  // 4. Center-outward 9x9 grid across [-0.85, 0.85]
  const offsets9 = [0, -0.2125, 0.2125, -0.425, 0.425, -0.6375, 0.6375, -0.85, 0.85];
  for (let iy = 0; iy < offsets9.length; iy++) {
    const oy = offsets9[iy];
    const candY = oy === 0 ? cy : addOffsetFromScreen(cy, oy, scale.mant, scale.exp, bits);
    for (let ix = 0; ix < offsets9.length; ix++) {
      if (now() - startTime > budgetMs) {
        return { rx: bestRx, ry: bestRy };
      }
      const ox = offsets9[ix];
      if (ox === 0 && oy === 0) continue;
      const candX =
        ox === 0 ? cx : addOffsetFromScreen(cx, ox * aspect, scale.mant, scale.exp, bits);
      const it = probeEscapeIter(formula, candX, candY, pBig, bits, maxIter, juliaMode, jx, jy);
      if (it > bestIter) {
        bestIter = it;
        bestRx = candX;
        bestRy = candY;
        if (bestIter >= maxIter) {
          return { rx: bestRx, ry: bestRy };
        }
      }
    }
  }

  // 5. Two-stage 5x5 local refinement around the deepest point found
  const refineRadii = [0.2, 0.05];
  const localSteps = [-1, -0.5, 0, 0.5, 1];
  for (const radius of refineRadii) {
    const baseRx = bestRx;
    const baseRy = bestRy;
    for (let iy = 0; iy < localSteps.length; iy++) {
      const oy = localSteps[iy] * radius;
      const candY = oy === 0 ? baseRy : addOffsetFromScreen(baseRy, oy, scale.mant, scale.exp, bits);
      for (let ix = 0; ix < localSteps.length; ix++) {
        if (now() - startTime > budgetMs) {
          return { rx: bestRx, ry: bestRy };
        }
        const ox = localSteps[ix] * radius;
        if (ox === 0 && oy === 0) continue;
        const candX =
          ox === 0 ? baseRx : addOffsetFromScreen(baseRx, ox * aspect, scale.mant, scale.exp, bits);
        const it = probeEscapeIter(formula, candX, candY, pBig, bits, maxIter, juliaMode, jx, jy);
        if (it > bestIter) {
          bestIter = it;
          bestRx = candX;
          bestRy = candY;
          if (bestIter >= maxIter) {
            return { rx: bestRx, ry: bestRy };
          }
        }
      }
    }
  }

  return { rx: bestRx, ry: bestRy };
}
