/**
 * Arbitrary-precision fixed-point arithmetic backed by native JS BigInt.
 * Represents values as `v / 2^bits`.
 */

/**
 * Determine required fractional bit depth for a given log2 zoom level.
 * Keeps at least 96 bits of guard precision beyond the viewport scale.
 * @param {number} log2Zoom
 * @returns {number}
 */
export function requiredBits(log2Zoom) {
  return Math.max(64, Math.ceil((Math.max(0, log2Zoom) + 96) / 64) * 64);
}

/**
 * Rescale a fixed-point BigInt from `fromBits` to `toBits`.
 * @param {bigint} v
 * @param {number} fromBits
 * @param {number} toBits
 * @returns {bigint}
 */
export function rescale(v, fromBits, toBits) {
  if (fromBits === toBits || v === 0n) return v;
  const diff = toBits - fromBits;
  return diff > 0 ? v << BigInt(diff) : v >> BigInt(-diff);
}

/**
 * Decompose a finite JS number into { m, e } such that num = m * 2^e, |m| in [0.5, 1) or 0.
 * @param {number} num
 * @returns {{ m: number, e: number }}
 */
export function decomposeFloat(num) {
  if (!Number.isFinite(num) || num === 0) return { m: 0, e: 0 };
  const sign = num < 0 ? -1 : 1;
  let abs = Math.abs(num);
  let e = 0;
  // Fast coarse exponent jump via Math.log2 so very large/small exponents take O(1) iterations.
  const approxE = Math.floor(Math.log2(abs)) + 1;
  if (approxE !== 0) {
    abs *= Math.pow(2, -approxE);
    e += approxE;
  }
  while (abs >= 1) {
    abs *= 0.5;
    e++;
  }
  while (abs > 0 && abs < 0.5) {
    abs *= 2;
    e--;
  }
  return { m: sign * abs, e };
}

/**
 * Convert a JS Number to fixed-point BigInt with `bits` fractional bits.
 * Safe for arbitrary `bits` (e.g. 512+) without float overflow.
 * @param {number} num
 * @param {number} bits
 * @returns {bigint}
 */
export function fromNumber(num, bits) {
  if (!Number.isFinite(num) || num === 0) return 0n;
  const { m, e } = decomposeFloat(num);
  const mant53 = BigInt(Math.round(m * 9007199254740992)); // 2^53
  const shift = bits + e - 53;
  if (shift >= 0) return mant53 << BigInt(shift);
  const rShift = BigInt(-shift);
  // Arithmetic right shift with round-to-nearest
  const neg = mant53 < 0n;
  const abs = neg ? -mant53 : mant53;
  const rounded = (abs + (1n << (rShift - 1n))) >> rShift;
  return neg ? -rounded : rounded;
}

/**
 * Convert a fixed-point BigInt (`v / 2^bits`) to JS Number without overflowing intermediate BigInt->Number casts.
 * @param {bigint} v
 * @param {number} bits
 * @returns {number}
 */
export function toNumber(v, bits) {
  if (v === 0n) return 0;
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const bitLen = abs.toString(2).length;
  if (bitLen <= 53) {
    const val = Number(abs) * Math.pow(2, -bits);
    return neg ? -val : val;
  }
  const drop = bitLen - 53;
  const top = Number(abs >> BigInt(drop));
  const val = top * Math.pow(2, drop - bits);
  return neg ? -val : val;
}

/**
 * Parse an arbitrary-length decimal string (e.g. "-0.743643887..." or "1.5e-30")
 * into a fixed-point BigInt scaled by 2^bits.
 * @param {string} str
 * @param {number} bits
 * @returns {bigint}
 */
export function fromDecimal(str, bits) {
  const cleaned = String(str).trim().replace(/_/g, '');
  if (!cleaned) return 0n;
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(cleaned);
  if (!match) {
    const fallback = Number(cleaned);
    return Number.isFinite(fallback) ? fromNumber(fallback, bits) : 0n;
  }
  const neg = match[1] === '-';
  const intPart = match[2] || '';
  const fracPart = match[3] || match[4] || '';
  const exp10 = match[5] ? parseInt(match[5], 10) : 0;

  const digitsStr = (intPart + fracPart).replace(/^0+/, '');
  if (!digitsStr) return 0n;

  const scale10 = exp10 - fracPart.length;
  const digits = BigInt(digitsStr);
  let num = digits << BigInt(bits);
  let den = 1n;

  if (scale10 >= 0) {
    num *= 10n ** BigInt(scale10);
  } else {
    den = 10n ** BigInt(-scale10);
  }

  // Rounded integer division
  const q = (num + (den >> 1n)) / den;
  return neg ? -q : q;
}

/**
 * Format a fixed-point BigInt (`v / 2^bits`) as a decimal string with `digits` fractional digits.
 * @param {bigint} v
 * @param {number} bits
 * @param {number} [digits=32]
 * @returns {string}
 */
export function toDecimal(v, bits, digits = 32) {
  if (v === 0n) return '0';
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const pow10 = 10n ** BigInt(digits);
  const twoPow = 1n << BigInt(bits);
  const scaled = (abs * pow10 + (twoPow >> 1n)) >> BigInt(bits);
  const intPart = scaled / pow10;
  const fracPart = scaled % pow10;

  if (digits <= 0 || fracPart === 0n) {
    return (neg ? '-' : '') + intPart.toString();
  }
  let fracStr = fracPart.toString().padStart(digits, '0').replace(/0+$/, '');
  if (!fracStr) return (neg ? '-' : '') + intPart.toString();
  return `${neg ? '-' : ''}${intPart.toString()}.${fracStr}`;
}

/**
 * Fixed-point multiplication `(a * b) / 2^bits`.
 * @param {bigint} a
 * @param {bigint} b
 * @param {number} bits
 * @returns {bigint}
 */
export function mul(a, b, bits) {
  if (a === 0n || b === 0n) return 0n;
  return (a * b) >> BigInt(bits);
}

/**
 * Add an offset `normOffset * scaleMant * 2^scaleExp` to a fixed-point `val` (at `bits`).
 * Works cleanly for `scaleExp` down to -2000+.
 * @param {bigint} val
 * @param {number} normOffset
 * @param {number} scaleMant
 * @param {number} scaleExp
 * @param {number} bits
 * @returns {bigint}
 */
export function addOffsetFromScreen(val, normOffset, scaleMant, scaleExp, bits) {
  const prod = normOffset * scaleMant;
  if (!Number.isFinite(prod) || prod === 0) return val;
  const { m, e } = decomposeFloat(prod);
  const mant53 = BigInt(Math.round(m * 9007199254740992));
  const shift = bits + scaleExp + e - 53;
  let delta;
  if (shift >= 0) {
    delta = mant53 << BigInt(shift);
  } else {
    const rShift = BigInt(-shift);
    const neg = mant53 < 0n;
    const abs = neg ? -mant53 : mant53;
    const rounded = (abs + (1n << (rShift - 1n))) >> rShift;
    delta = neg ? -rounded : rounded;
  }
  return val + delta;
}

/**
 * Compute `(a - b) / 2^bits` as normalized float-exponent pair `{ m, e }`
 * where value = `m * 2^e` with `|m|` in `[0.5, 1)` (or `{ m: 0, e: 0 }`).
 * @param {bigint} a
 * @param {bigint} b
 * @param {number} bits
 * @returns {{ m: number, e: number }}
 */
export function diffToFloatExp(a, b, bits) {
  const diff = a - b;
  if (diff === 0n) return { m: 0, e: 0 };
  const neg = diff < 0n;
  const abs = neg ? -diff : diff;
  const bitLen = abs.toString(2).length;
  let top53;
  if (bitLen > 53) {
    top53 = Number(abs >> BigInt(bitLen - 53)) / 9007199254740992;
  } else {
    top53 = Number(abs) / Math.pow(2, bitLen);
  }
  // Normalize in case rounding pushed top53 to 1.0
  if (top53 >= 1) {
    top53 *= 0.5;
    return { m: neg ? -top53 : top53, e: bitLen - bits + 1 };
  }
  return { m: neg ? -top53 : top53, e: bitLen - bits };
}

/**
 * Compute scale `{ mant, exp }` for a given `log2Zoom` (where half-height = `2.0 * 2^(-log2Zoom)`).
 * @param {number} log2Zoom
 * @returns {{ mant: number, exp: number }}
 */
export function zoomToScale(log2Zoom) {
  // Base half-height at log2Zoom=0 is 1.5 (fits full Mandelbrot [-2, 1] x [-1.5, 1.5])
  const log2Scale = Math.log2(1.5) - log2Zoom;
  const exp = Math.floor(log2Scale) + 1;
  const mant = Math.pow(2, log2Scale - exp); // in [0.5, 1)
  return { mant, exp };
}

/**
 * Format zoom factor `2^log2Zoom` cleanly at arbitrary depth.
 * @param {number} log2Zoom
 * @returns {string}
 */
const LOG10_2 = Math.log10(2);

export function formatZoom(log2Zoom) {
  if (!Number.isFinite(log2Zoom) || log2Zoom <= 0.01) {
    return `${Math.pow(2, Math.max(0, log2Zoom)).toFixed(2)}×`;
  }
  const log10 = log2Zoom * LOG10_2;
  if (log10 < 6) {
    const val = Math.pow(2, log2Zoom);
    if (val < 100) return `${val.toFixed(2)}×`;
    return `${Math.round(val).toLocaleString('en-US')}×`;
  }
  let exp = Math.floor(log10);
  let mant = Math.pow(10, log10 - exp);
  if (mant >= 9.995) {
    mant /= 10;
    exp += 1;
  }
  return `${mant.toFixed(2)} × 10^${exp}×`;
}
