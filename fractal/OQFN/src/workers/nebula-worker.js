/**
 * Progressive Monte-Carlo Nebulabrot / Buddhabrot Web Worker.
 * Accumulates escaping orbit densities into RGB channels:
 * - R: deep trajectories [80..maxIter]
 * - G: mid trajectories [25..80)
 * - B: fast trajectories [5..25)
 */

const FORMULA_INDEX = {
  mandelbrot: 0,
  burning_ship: 1,
  tricorn: 2,
  cubic: 3,
  quartic: 4,
  celtic: 5,
  perp_ship: 6,
  phoenix: 7,
};

// Formulas with f(conj(z), conj(c)) == conj(f(z, c))
const SYMMETRIC_FORMULAS = new Set([0, 2, 3, 4, 5, 7]);

let state = {
  width: 256,
  height: 256,
  aspect: 1,
  formulaId: 0,
  cx: -0.5,
  cy: 0,
  halfHeight: 1.5,
  maxIter: 400,
  juliaMode: false,
  jx: 0,
  jy: 0,
  phoenixP: -0.5,
  bins: new Float32Array(256 * 256 * 3),
  trajX: new Float64Array(401),
  trajY: new Float64Array(401),
  samples: 0,
};

let running = false;
let timerId = null;
let rngState = (Date.now() ^ 0x9e3779b9) | 1;

function nextRand() {
  let x = rngState | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  rngState = x;
  return (x >>> 0) * 2.3283064365386963e-10; // / 2^32
}

function clearTimer() {
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
}

function scheduleNext() {
  if (!running || timerId !== null) return;
  timerId = setTimeout(() => {
    timerId = null;
    if (!running) return;
    runBatch(25000);
    if (running) scheduleNext();
  }, 0);
}

function postFrame() {
  const density = new Float32Array(state.bins);
  self.postMessage(
    {
      type: 'frame',
      width: state.width,
      height: state.height,
      density,
      samples: state.samples,
    },
    [density.buffer]
  );
}

function runBatch(batchSize) {
  const {
    width,
    height,
    aspect,
    formulaId,
    cx: viewCx,
    cy: viewCy,
    halfHeight,
    maxIter,
    juliaMode,
    jx,
    jy,
    phoenixP,
    bins,
    trajX,
    trajY,
  } = state;

  const halfWidth = halfHeight * aspect;
  const minX = viewCx - halfWidth;
  const minY = viewCy - halfHeight;
  const scaleX = width / (2 * halfWidth);
  const scaleY = height / (2 * halfHeight);

  const isZoomed = halfHeight < 0.8;
  const canMirror = SYMMETRIC_FORMULAS.has(formulaId) && (!juliaMode || jy === 0);
  const mirrorLocal = canMirror && Math.abs(viewCy) < halfHeight * 0.5;
  const bailout2 = 16.0;

  // Global sampling domain
  const gMinX = -2.2;
  const gSpanX = !juliaMode && formulaId === 0 ? 3.6 : 4.4; // [-2.2, 1.4] for Mandelbrot, [-2.2, 2.2] otherwise
  const gMinY = !juliaMode && formulaId === 0 ? -1.6 : -2.2;
  const gSpanY = !juliaMode && formulaId === 0 ? 3.2 : 4.4;

  // Local importance sampling domain around viewport (2x viewport so edges remain seamless)
  const lMinX = viewCx - 2.0 * halfWidth;
  const lSpanX = 4.0 * halfWidth;
  const lMinY = viewCy - 2.0 * halfHeight;
  const lSpanY = 4.0 * halfHeight;

  for (let s = 0; s < batchSize; s++) {
    const isLocal = isZoomed && (s & 1) === 1;
    const sx = isLocal ? lMinX + nextRand() * lSpanX : gMinX + nextRand() * gSpanX;
    const sy = isLocal ? lMinY + nextRand() * lSpanY : gMinY + nextRand() * gSpanY;

    // Fast O(1) cardioid & period-2 bulb rejection for classic Mandelbrot
    if (!juliaMode && formulaId === 0) {
      const xm = sx - 0.25;
      const y2 = sy * sy;
      const q = xm * xm + y2;
      if (q * (q + xm) < 0.25 * y2) continue;
      const xb = sx + 1.0;
      if (xb * xb + y2 < 0.0625) continue;
    }

    let zx = juliaMode ? sx : 0.0;
    let zy = juliaMode ? sy : 0.0;
    const cRe = juliaMode ? jx : sx;
    const cIm = juliaMode ? jy : sy;
    let px = 0.0;
    let py = 0.0;

    let trajLen = 0;
    let escaped = false;
    let escIter = 0;

    if (juliaMode) {
      trajX[0] = zx;
      trajY[0] = zy;
      trajLen = 1;
    }

    for (let iter = 1; iter <= maxIter; iter++) {
      const zx2 = zx * zx;
      const zy2 = zy * zy;
      let nx;
      let ny;

      switch (formulaId) {
        case 0: // mandelbrot
          nx = zx2 - zy2 + cRe;
          ny = 2.0 * zx * zy + cIm;
          break;
        case 1: { // burning_ship
          const ax = zx < 0 ? -zx : zx;
          const ay = zy < 0 ? -zy : zy;
          nx = zx2 - zy2 + cRe;
          ny = 2.0 * ax * ay + cIm;
          break;
        }
        case 2: // tricorn
          nx = zx2 - zy2 + cRe;
          ny = -2.0 * zx * zy + cIm;
          break;
        case 3: // cubic
          nx = zx * (zx2 - 3.0 * zy2) + cRe;
          ny = zy * (3.0 * zx2 - zy2) + cIm;
          break;
        case 4: { // quartic
          const x2 = zx2 - zy2;
          const y2 = 2.0 * zx * zy;
          nx = x2 * x2 - y2 * y2 + cRe;
          ny = 2.0 * x2 * y2 + cIm;
          break;
        }
        case 5: { // celtic
          const d = zx2 - zy2;
          nx = (d < 0 ? -d : d) + cRe;
          ny = 2.0 * zx * zy + cIm;
          break;
        }
        case 6: { // perp_ship
          const ay = zy < 0 ? -zy : zy;
          nx = zx2 - zy2 + cRe;
          ny = -2.0 * zx * ay + cIm;
          break;
        }
        case 7: // phoenix
          nx = zx2 - zy2 + cRe + phoenixP * px;
          ny = 2.0 * zx * zy + cIm + phoenixP * py;
          break;
        default:
          nx = zx2 - zy2 + cRe;
          ny = 2.0 * zx * zy + cIm;
          break;
      }

      px = zx;
      py = zy;
      zx = nx;
      zy = ny;

      if (zx * zx + zy * zy > bailout2) {
        escaped = true;
        escIter = iter;
        break;
      }

      trajX[trajLen] = zx;
      trajY[trajLen] = zy;
      trajLen++;
    }

    if (!escaped || escIter < 5) continue;

    const channel = escIter >= 80 ? 0 : escIter >= 25 ? 1 : 2;
    const doMirror = canMirror && (!isLocal || mirrorLocal);

    for (let k = 0; k < trajLen; k++) {
      const tx = trajX[k];
      const ty = trajY[k];
      const ix = Math.floor((tx - minX) * scaleX);
      if (ix >= 0 && ix < width) {
        const iy = Math.floor((ty - minY) * scaleY);
        if (iy >= 0 && iy < height) {
          bins[(iy * width + ix) * 3 + channel] += 1;
        }
        if (doMirror && ty !== 0) {
          const iym = Math.floor((-ty - minY) * scaleY);
          if (iym >= 0 && iym < height) {
            bins[(iym * width + ix) * 3 + channel] += 1;
          }
        }
      }
    }
  }

  state.samples += batchSize;
  postFrame();
}

self.onmessage = (e) => {
  const msg = e.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'reset': {
      clearTimer();
      const width = Math.max(1, Math.floor(msg.width || 256));
      const height = Math.max(1, Math.floor(msg.height || 256));
      const maxIter = Math.max(16, Math.floor(msg.maxIter || 400));
      const aspect = msg.aspect != null ? msg.aspect : width / height;

      state = {
        width,
        height,
        aspect,
        formulaId: FORMULA_INDEX[msg.formula] ?? 0,
        cx: msg.cx ?? -0.5,
        cy: msg.cy ?? 0,
        halfHeight: msg.halfHeight ?? 1.5,
        maxIter,
        juliaMode: Boolean(msg.juliaMode),
        jx: msg.jx ?? 0,
        jy: msg.jy ?? 0,
        phoenixP: msg.phoenixP ?? -0.5,
        bins: new Float32Array(width * height * 3),
        trajX: new Float64Array(maxIter + 1),
        trajY: new Float64Array(maxIter + 1),
        samples: 0,
      };

      running = !msg.paused;
      if (running) scheduleNext();
      break;
    }
    case 'step': {
      const batchSize = Math.max(1, Math.floor(msg.batchSize || 25000));
      runBatch(batchSize);
      break;
    }
    case 'pause': {
      running = false;
      clearTimer();
      break;
    }
    case 'resume': {
      running = true;
      scheduleNext();
      break;
    }
  }
};
