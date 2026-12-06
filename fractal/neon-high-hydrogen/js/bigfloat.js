(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;
  root.FractalApp = root.FractalApp || {};

  const TOP_NIBBLE_BITS = [0, 1, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4];
  const f64Buf = new ArrayBuffer(8);
  const f64View = new Float64Array(f64Buf);
  const u64View = new BigUint64Array(f64Buf);

  const LOG10_2 = Math.LOG10E * Math.LN2;
  const POW2_53 = 9007199254740992; // 2^53
  const POW2_52 = 4503599627370496; // 2^52
  const BAILOUT_BF = { m: 65536n, e: 0 };

  function bitLength(absM) {
    if (absM === 0n) return 0;
    const hex = absM.toString(16);
    return (hex.length - 1) * 4 + TOP_NIBBLE_BITS[parseInt(hex[0], 16)];
  }

  function normalize(m, e, prec) {
    if (m === 0n) return { m: 0n, e: 0 };
    const p = prec === undefined ? 128 : Math.max(1, prec | 0);
    const neg = m < 0n;
    let absM = neg ? -m : m;
    const bits = bitLength(absM);

    if (bits > p) {
      const shift = bits - p;
      const roundBit = (absM >> BigInt(shift - 1)) & 1n;
      absM = (absM >> BigInt(shift)) + roundBit;
      e += shift;
      // Handle carry out from rounding all-1s up to p + 1 bits
      if (absM >= (1n << BigInt(p))) {
        absM >>= 1n;
        e += 1;
      }
    }

    return { m: neg ? -absM : absM, e: e };
  }

  function fromNumber(x, prec) {
    if (x === 0 || !Number.isFinite(x)) return { m: 0n, e: 0 };
    const p = prec === undefined ? 128 : prec;
    f64View[0] = x;
    const bits = u64View[0];
    const sign = (bits >> 63n) !== 0n;
    const expBits = Number((bits >> 52n) & 0x7ffn);
    const frac = bits & 0xfffffffffffffn;

    let m;
    let e;
    if (expBits === 0) {
      // Subnormal
      m = frac;
      e = -1074;
    } else {
      // Normal
      m = (1n << 52n) | frac;
      e = expBits - 1075;
    }

    return normalize(sign ? -m : m, e, p);
  }

  function abs(a) {
    if (!a || a.m === 0n) return { m: 0n, e: 0 };
    return { m: a.m < 0n ? -a.m : a.m, e: a.e };
  }

  function neg(a) {
    if (!a || a.m === 0n) return { m: 0n, e: 0 };
    return { m: -a.m, e: a.e };
  }

  function cmp(a, b) {
    const am = a ? a.m : 0n;
    const bm = b ? b.m : 0n;
    if (am === 0n && bm === 0n) return 0;
    if (am === 0n) return bm > 0n ? -1 : 1;
    if (bm === 0n) return am > 0n ? 1 : -1;

    const aNeg = am < 0n;
    const bNeg = bm < 0n;
    if (aNeg !== bNeg) return aNeg ? -1 : 1;

    const absA = aNeg ? -am : am;
    const absB = bNeg ? -bm : bm;
    const msbA = bitLength(absA) + a.e;
    const msbB = bitLength(absB) + b.e;

    let magCmp = 0;
    if (msbA !== msbB) {
      magCmp = msbA > msbB ? 1 : -1;
    } else if (a.e === b.e) {
      magCmp = absA === absB ? 0 : (absA > absB ? 1 : -1);
    } else if (a.e > b.e) {
      const shiftedA = absA << BigInt(a.e - b.e);
      magCmp = shiftedA === absB ? 0 : (shiftedA > absB ? 1 : -1);
    } else {
      const shiftedB = absB << BigInt(b.e - a.e);
      magCmp = absA === shiftedB ? 0 : (absA > shiftedB ? 1 : -1);
    }

    return aNeg ? -magCmp : magCmp;
  }

  function add(a, b, prec) {
    const p = prec === undefined ? 128 : Math.max(1, prec | 0);
    if (!a || a.m === 0n) return normalize(b ? b.m : 0n, b ? b.e : 0, p);
    if (!b || b.m === 0n) return normalize(a.m, a.e, p);

    const absA = a.m < 0n ? -a.m : a.m;
    const absB = b.m < 0n ? -b.m : b.m;
    const msbA = bitLength(absA) + a.e;
    const msbB = bitLength(absB) + b.e;

    if (msbA - msbB > p + 32) return normalize(a.m, a.e, p);
    if (msbB - msbA > p + 32) return normalize(b.m, b.e, p);

    if (a.e === b.e) {
      return normalize(a.m + b.m, a.e, p);
    }

    const minE = Math.max(Math.min(a.e, b.e), Math.max(msbA, msbB) - p - 32);
    const ma = a.e >= minE ? (a.m << BigInt(a.e - minE)) : (a.m >> BigInt(minE - a.e));
    const mb = b.e >= minE ? (b.m << BigInt(b.e - minE)) : (b.m >> BigInt(minE - b.e));
    return normalize(ma + mb, minE, p);
  }

  function sub(a, b, prec) {
    if (!b || b.m === 0n) return normalize(a ? a.m : 0n, a ? a.e : 0, prec);
    return add(a, { m: -b.m, e: b.e }, prec);
  }

  function mul(a, b, prec) {
    if (!a || !b || a.m === 0n || b.m === 0n) return { m: 0n, e: 0 };
    return normalize(a.m * b.m, a.e + b.e, prec);
  }

  function div(a, b, prec) {
    if (!a || !b || a.m === 0n || b.m === 0n) return { m: 0n, e: 0 };
    const p = prec === undefined ? 128 : Math.max(1, prec | 0);
    const negSign = (a.m < 0n) !== (b.m < 0n);
    const absA = a.m < 0n ? -a.m : a.m;
    const absB = b.m < 0n ? -b.m : b.m;

    const bitsA = bitLength(absA);
    const bitsB = bitLength(absB);
    const shift = Math.max(0, p + 4 + bitsB - bitsA);
    const num = shift > 0 ? (absA << BigInt(shift)) : absA;
    const q = num / absB;

    return normalize(negSign ? -q : q, a.e - b.e - shift, p);
  }

  function fromString(str, prec) {
    if (typeof str !== 'string') return { m: 0n, e: 0 };
    const p = prec === undefined ? 128 : Math.max(1, prec | 0);
    const match = /^\s*([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?\s*$/.exec(str);
    if (!match) return { m: 0n, e: 0 };

    const signStr = match[1];
    const intPart = match[2] || '';
    const fracPart = match[3] || match[4] || '';
    const expPart = match[5];

    let digits = intPart + fracPart;
    if (!digits) return { m: 0n, e: 0 };

    // Strip trailing zeros to reduce power-of-10 exponentiation size
    let trailingZeros = 0;
    while (trailingZeros < digits.length && digits.charCodeAt(digits.length - 1 - trailingZeros) === 48) {
      trailingZeros++;
    }
    if (trailingZeros === digits.length) return { m: 0n, e: 0 };
    if (trailingZeros > 0) {
      digits = digits.slice(0, digits.length - trailingZeros);
    }

    let num = BigInt(digits);
    if (signStr === '-') num = -num;

    const expVal = expPart ? parseInt(expPart, 10) : 0;
    if (!Number.isFinite(expVal)) return { m: 0n, e: 0 };
    const decExp = expVal - fracPart.length + trailingZeros;

    if (decExp >= 0) {
      const scaled = num * (10n ** BigInt(decExp));
      return normalize(scaled, 0, p);
    }
    const q = div({ m: num, e: 0 }, { m: 10n ** BigInt(-decExp), e: 0 }, p + 16);
    return normalize(q.m, q.e, p);
  }

  function toNumber(bf) {
    if (!bf || bf.m === 0n) return 0;
    const sign = bf.m < 0n ? -1 : 1;
    const absM = bf.m < 0n ? -bf.m : bf.m;
    const bits = bitLength(absM);

    let top;
    let exp;
    if (bits > 53) {
      const shift = bits - 53;
      const roundBit = (absM >> BigInt(shift - 1)) & 1n;
      top = Number((absM >> BigInt(shift)) + roundBit);
      exp = bf.e + shift;
    } else {
      top = Number(absM);
      exp = bf.e;
    }

    if (exp > 1024) return sign * Infinity;
    if (exp < -1130) return 0;

    let val = sign * top;
    while (exp > 512) {
      val *= Math.pow(2, 512);
      exp -= 512;
      if (!Number.isFinite(val)) return val;
    }
    while (exp < -512) {
      val *= Math.pow(2, -512);
      exp += 512;
      if (val === 0) return 0;
    }
    return val * Math.pow(2, exp);
  }

  function toScaledFloat(bf) {
    if (!bf || bf.m === 0n) return { mant: 0, exp: 0 };
    const sign = bf.m < 0n ? -1 : 1;
    const absM = bf.m < 0n ? -bf.m : bf.m;
    const bits = bitLength(absM);
    let exp = bf.e + bits;

    let top53;
    if (bits > 53) {
      const shift = bits - 53;
      const roundBit = (absM >> BigInt(shift - 1)) & 1n;
      top53 = Number((absM >> BigInt(shift)) + roundBit);
      if (top53 >= POW2_53) {
        top53 = POW2_52;
        exp += 1;
      }
    } else {
      top53 = Number(absM << BigInt(53 - bits));
    }

    return {
      mant: (sign * top53) / POW2_53,
      exp: exp
    };
  }

  function log10(bf) {
    if (!bf || bf.m === 0n) return -Infinity;
    const sf = toScaledFloat(bf);
    return Math.log10(Math.abs(sf.mant)) + sf.exp * LOG10_2;
  }

  function scaleAndRoundDecimal(absM, binExp, decShift) {
    // Computes round(absM * 2^binExp * 10^decShift)
    // = round(absM * 2^(binExp + decShift) * 5^decShift)
    const pow2 = binExp + decShift;
    const pow5 = decShift;
    let num = pow2 >= 0 ? (absM << BigInt(pow2)) : absM;
    let den = pow2 < 0 ? (1n << BigInt(-pow2)) : 1n;

    if (pow5 >= 0) {
      num *= 5n ** BigInt(pow5);
    } else {
      den *= 5n ** BigInt(-pow5);
    }

    return (num + (den >> 1n)) / den;
  }

  function toString(bf, sigDigits) {
    if (!bf || bf.m === 0n) return '0';
    const sig = sigDigits === undefined ? 40 : Math.max(1, sigDigits | 0);
    const sign = bf.m < 0n ? '-' : '';
    const absM = bf.m < 0n ? -bf.m : bf.m;

    let exp10 = Math.floor(log10(bf));
    const minQ = 10n ** BigInt(sig - 1);
    const maxQ = minQ * 10n;

    let q = scaleAndRoundDecimal(absM, bf.e, sig - 1 - exp10);
    let guard = 0;
    while ((q < minQ || q >= maxQ) && guard < 4) {
      if (q < minQ) exp10 -= 1;
      else exp10 += 1;
      q = scaleAndRoundDecimal(absM, bf.e, sig - 1 - exp10);
      guard++;
    }

    const digits = q.toString(10);

    if (Math.abs(exp10) < 12) {
      if (exp10 >= digits.length - 1) {
        return sign + digits + '0'.repeat(exp10 - (digits.length - 1));
      }
      if (exp10 >= 0) {
        const intPart = digits.slice(0, exp10 + 1);
        const fracPart = digits.slice(exp10 + 1).replace(/0+$/, '');
        return fracPart ? `${sign}${intPart}.${fracPart}` : `${sign}${intPart}`;
      }
      const fracPart = ('0'.repeat(-exp10 - 1) + digits).replace(/0+$/, '');
      return fracPart ? `${sign}0.${fracPart}` : '0';
    }

    const fracPart = digits.slice(1).replace(/0+$/, '');
    const mantStr = fracPart ? `${digits[0]}.${fracPart}` : digits[0];
    const expSign = exp10 >= 0 ? '+' : '';
    return `${sign}${mantStr}e${expSign}${exp10}`;
  }

  function requiredBits(zoomLog10) {
    const z = Number.isFinite(zoomLog10) ? zoomLog10 : 0;
    return Math.max(80, Math.ceil(z * 3.321928 + 64));
  }

  const BigFloat = {
    normalize,
    fromNumber,
    fromString,
    toNumber,
    toScaledFloat,
    log10,
    toString,
    add,
    sub,
    mul,
    div,
    abs,
    neg,
    cmp,
    requiredBits
  };

  function toBF(v, prec) {
    if (v == null) return { m: 0n, e: 0 };
    if (typeof v === 'object' && typeof v.m === 'bigint') return normalize(v.m, v.e, prec);
    if (typeof v === 'string') return fromString(v, prec);
    if (typeof v === 'number') return fromNumber(v, prec);
    return { m: 0n, e: 0 };
  }

  function stepFormula(formulaId, xr, xi, cr, ci, prec) {
    switch (formulaId) {
      case 'burning_ship': {
        const x2 = mul(xr, xr, prec);
        const y2 = mul(xi, xi, prec);
        const xy = mul(xr, xi, prec);
        const twoAbsXY = abs(xy.m === 0n ? xy : { m: xy.m, e: xy.e + 1 });
        return {
          xr: add(sub(x2, y2, prec), cr, prec),
          xi: add(twoAbsXY, ci, prec),
          mag2: add(x2, y2, prec)
        };
      }
      case 'tricorn': {
        const x2 = mul(xr, xr, prec);
        const y2 = mul(xi, xi, prec);
        const xy = mul(xr, xi, prec);
        const negTwoXY = xy.m === 0n ? { m: 0n, e: 0 } : { m: -xy.m, e: xy.e + 1 };
        return {
          xr: add(sub(x2, y2, prec), cr, prec),
          xi: add(negTwoXY, ci, prec),
          mag2: add(x2, y2, prec)
        };
      }
      case 'multibrot3': {
        const x2 = mul(xr, xr, prec);
        const y2 = mul(xi, xi, prec);
        const three = { m: 3n, e: 0 };
        const threeY2 = mul(y2, three, prec);
        const threeX2 = mul(x2, three, prec);
        const nx = add(mul(xr, sub(x2, threeY2, prec), prec), cr, prec);
        const ny = add(mul(xi, sub(threeX2, y2, prec), prec), ci, prec);
        return {
          xr: nx,
          xi: ny,
          mag2: add(x2, y2, prec)
        };
      }
      case 'multibrot4': {
        const x2 = mul(xr, xr, prec);
        const y2 = mul(xi, xi, prec);
        const x4 = mul(x2, x2, prec);
        const y4 = mul(y2, y2, prec);
        const x2y2 = mul(x2, y2, prec);
        const sixX2Y2 = mul(x2y2, { m: 6n, e: 0 }, prec);
        const xy = mul(xr, xi, prec);
        const fourXY = xy.m === 0n ? { m: 0n, e: 0 } : { m: xy.m, e: xy.e + 2 };
        const nx = add(add(sub(x4, sixX2Y2, prec), y4, prec), cr, prec);
        const ny = add(mul(fourXY, sub(x2, y2, prec), prec), ci, prec);
        return {
          xr: nx,
          xi: ny,
          mag2: add(x2, y2, prec)
        };
      }
      case 'celtic': {
        const x2 = mul(xr, xr, prec);
        const y2 = mul(xi, xi, prec);
        const xy = mul(xr, xi, prec);
        const twoXY = xy.m === 0n ? { m: 0n, e: 0 } : { m: xy.m, e: xy.e + 1 };
        return {
          xr: add(abs(sub(x2, y2, prec)), cr, prec),
          xi: add(twoXY, ci, prec),
          mag2: add(x2, y2, prec)
        };
      }
      case 'buffalo': {
        const x2 = mul(xr, xr, prec);
        const y2 = mul(xi, xi, prec);
        const xy = mul(xr, xi, prec);
        const twoAbsXY = abs(xy.m === 0n ? xy : { m: xy.m, e: xy.e + 1 });
        return {
          xr: add(abs(sub(x2, y2, prec)), cr, prec),
          xi: add(twoAbsXY, ci, prec),
          mag2: add(x2, y2, prec)
        };
      }
      case 'mandelbrot':
      default: {
        const x2 = mul(xr, xr, prec);
        const y2 = mul(xi, xi, prec);
        const xy = mul(xr, xi, prec);
        const twoXY = xy.m === 0n ? { m: 0n, e: 0 } : { m: xy.m, e: xy.e + 1 };
        return {
          xr: add(sub(x2, y2, prec), cr, prec),
          xi: add(twoXY, ci, prec),
          mag2: add(x2, y2, prec)
        };
      }
    }
  }

  function probeCandidate(formulaId, cr, ci, probeMax, prec) {
    let xr = { m: 0n, e: 0 };
    let xi = { m: 0n, e: 0 };
    for (let i = 0; i < probeMax; i++) {
      const next = stepFormula(formulaId, xr, xi, cr, ci, prec);
      if (cmp(next.mag2, BAILOUT_BF) > 0) {
        return { escaped: true, iters: i };
      }
      xr = next.xr;
      xi = next.xi;
    }
    return { escaped: false, iters: probeMax };
  }

  function computeReferenceOrbit(opts) {
    const o = opts || {};
    const formulaId = o.formulaId || 'mandelbrot';
    const maxIter = Math.max(1, (o.maxIter || 1000) | 0);
    const precBits = Math.max(80, (o.precBits || 128) | 0);
    const isJulia = Boolean(o.isJulia);

    const centerRe = toBF(o.centerRe, precBits);
    const centerIm = toBF(o.centerIm, precBits);
    const halfH = toBF(o.viewHalfHeight, precBits);

    let refRe = centerRe;
    let refIm = centerIm;

    if (!isJulia) {
      const probeMax = Math.min(maxIter, 512);
      const offset = mul(halfH, fromNumber(0.2, precBits), precBits);
      const candidates = [
        { re: centerRe, im: centerIm },
        { re: add(centerRe, offset, precBits), im: centerIm },
        { re: sub(centerRe, offset, precBits), im: centerIm },
        { re: centerRe, im: add(centerIm, offset, precBits) },
        { re: centerRe, im: sub(centerIm, offset, precBits) }
      ];

      let bestIdx = 0;
      let bestIters = -1;
      let bestNonEscaped = false;

      for (let i = 0; i < candidates.length; i++) {
        const res = probeCandidate(formulaId, candidates[i].re, candidates[i].im, probeMax, precBits);
        if (!res.escaped) {
          bestIdx = i;
          bestNonEscaped = true;
          break;
        }
        if (!bestNonEscaped && res.iters > bestIters) {
          bestIters = res.iters;
          bestIdx = i;
        }
      }

      refRe = candidates[bestIdx].re;
      refIm = candidates[bestIdx].im;
    }

    let xr;
    let xi;
    let cr;
    let ci;
    if (isJulia) {
      xr = refRe;
      xi = refIm;
      cr = toBF(o.juliaRe, precBits);
      ci = toBF(o.juliaIm, precBits);
    } else {
      xr = { m: 0n, e: 0 };
      xi = { m: 0n, e: 0 };
      cr = refRe;
      ci = refIm;
    }

    const data = new Float32Array((maxIter + 1) * 2);
    let length = 0;
    let escaped = false;

    for (let n = 0; n <= maxIter; n++) {
      data[n * 2] = toNumber(xr);
      data[n * 2 + 1] = toNumber(xi);
      length = n + 1;

      const next = stepFormula(formulaId, xr, xi, cr, ci, precBits);
      if (cmp(next.mag2, BAILOUT_BF) > 0) {
        escaped = true;
        break;
      }
      xr = next.xr;
      xi = next.xi;
    }

    return {
      data,
      length,
      refRe,
      refIm,
      escaped
    };
  }

  root.FractalApp.BigFloat = BigFloat;
  root.FractalApp.computeReferenceOrbit = computeReferenceOrbit;
})();
