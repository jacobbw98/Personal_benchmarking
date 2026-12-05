/**
 * Feature 11: Math Telemetry, Fractal Dimension & Histogram Equalization
 * Computes 64-bin escape-time histograms, 256-entry CDF LUTs for histogram
 * equalization, box-counting boundary fractal dimension, and sparkline rendering.
 */

/**
 * Compute escape-time telemetry, histogram equalization CDF, and boundary box-counting dimension.
 * @param {Float32Array} fieldData
 * @param {number} gridW
 * @param {number} gridH
 * @param {number} [maxIter=0]
 * @returns {{ bins: Float32Array, cdfLut: Uint8Array, dimension: number, interiorPct: number }}
 */
export function computeFieldStats(fieldData, gridW, gridH, maxIter = 0) {
  const bins = new Float32Array(64);
  const cdfLut = new Uint8Array(256);

  const totalPixels = gridW * gridH;
  if (!fieldData || totalPixels <= 0) {
    for (let i = 0; i < 256; i++) cdfLut[i] = i;
    return { bins, cdfLut, dimension: 1.0, interiorPct: 0 };
  }

  let interiorCount = 0;
  let escapedCount = 0;
  let observedMax = 0;

  for (let i = 0; i < totalPixels; i++) {
    const val = fieldData[i * 4];
    if (val < 0 || !Number.isFinite(val)) {
      interiorCount++;
    } else {
      escapedCount++;
      if (val > observedMax) observedMax = val;
    }
  }

  const interiorPct = (interiorCount / totalPixels) * 100;
  const refMax = Math.max(maxIter > 0 ? maxIter : observedMax, 16);
  const logDenom = Math.log(1 + refMax);

  const hist256 = new Uint32Array(256);
  const rawBins = new Uint32Array(64);

  if (escapedCount > 0) {
    for (let i = 0; i < totalPixels; i++) {
      const val = fieldData[i * 4];
      if (val < 0 || !Number.isFinite(val)) continue;
      const norm = Math.max(0, Math.min(1, Math.log1p(val) / logDenom));
      const b64 = Math.min(63, Math.floor(norm * 63.999));
      const b256 = Math.min(255, Math.floor(norm * 255.999));
      rawBins[b64]++;
      hist256[b256]++;
    }

    let maxBin = 1;
    for (let i = 0; i < 64; i++) {
      if (rawBins[i] > maxBin) maxBin = rawBins[i];
    }
    for (let i = 0; i < 64; i++) {
      bins[i] = rawBins[i] / maxBin;
    }

    let cum = 0;
    let prev = 0;
    for (let i = 0; i < 256; i++) {
      cum += hist256[i];
      const eq = Math.max(prev, Math.min(255, Math.round((cum / escapedCount) * 255)));
      cdfLut[i] = eq;
      prev = eq;
    }
  } else {
    for (let i = 0; i < 256; i++) cdfLut[i] = i;
  }

  // Binary boundary mask for box-counting dimension
  const mask = new Uint8Array(totalPixels);
  let boundaryCount = 0;

  for (let y = 0; y < gridH; y++) {
    const row = y * gridW;
    for (let x = 0; x < gridW; x++) {
      const idx = row + x;
      const interior = fieldData[idx * 4] < 0;
      let isBoundary = false;

      if (x > 0 && (fieldData[(idx - 1) * 4] < 0) !== interior) isBoundary = true;
      else if (x < gridW - 1 && (fieldData[(idx + 1) * 4] < 0) !== interior) isBoundary = true;
      else if (y > 0 && (fieldData[(idx - gridW) * 4] < 0) !== interior) isBoundary = true;
      else if (y < gridH - 1 && (fieldData[(idx + gridW) * 4] < 0) !== interior) isBoundary = true;

      if (isBoundary) {
        mask[idx] = 1;
        boundaryCount++;
      }
    }
  }

  let dimension = 1.0;
  if (boundaryCount >= 2) {
    const boxSizes = [1, 2, 4, 8, 16];
    const xs = [];
    const ys = [];

    for (const s of boxSizes) {
      if (s > gridW || s > gridH) continue;
      let occupied = 0;
      for (let by = 0; by < gridH; by += s) {
        const yEnd = Math.min(gridH, by + s);
        for (let bx = 0; bx < gridW; bx += s) {
          const xEnd = Math.min(gridW, bx + s);
          let hit = false;
          for (let yy = by; yy < yEnd && !hit; yy++) {
            const rOff = yy * gridW;
            for (let xx = bx; xx < xEnd; xx++) {
              if (mask[rOff + xx]) {
                hit = true;
                break;
              }
            }
          }
          if (hit) occupied++;
        }
      }
      if (occupied > 0) {
        const eps = s / gridW;
        xs.push(Math.log(1 / eps));
        ys.push(Math.log(occupied));
      }
    }

    if (xs.length >= 2) {
      let meanX = 0;
      let meanY = 0;
      for (let i = 0; i < xs.length; i++) {
        meanX += xs[i];
        meanY += ys[i];
      }
      meanX /= xs.length;
      meanY /= ys.length;

      let num = 0;
      let den = 0;
      for (let i = 0; i < xs.length; i++) {
        const dx = xs[i] - meanX;
        const dy = ys[i] - meanY;
        num += dx * dy;
        den += dx * dx;
      }
      if (den > 1e-12) {
        dimension = Math.max(1.0, Math.min(2.0, num / den));
      }
    }
  }

  return { bins, cdfLut, dimension, interiorPct };
}

/**
 * Draw a glowing area sparkline histogram onto a 2D canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {Float32Array|number[]} bins
 * @param {string} [accentColor='#22d3ee']
 */
export function drawHistogram(canvas, bins, accentColor = '#22d3ee') {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width || 220;
  const h = canvas.height || 56;
  ctx.clearRect(0, 0, w, h);

  if (!bins || bins.length === 0) return;

  const padX = 2;
  const padTop = 6;
  const padBot = 3;
  const plotW = Math.max(1, w - padX * 2);
  const plotH = Math.max(1, h - padTop - padBot);
  const n = bins.length;

  ctx.save();

  // Subtle baseline grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, h - padBot);
  ctx.lineTo(w - padX, h - padBot);
  ctx.stroke();

  const points = [];
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0;
    const v = Math.max(0, Math.min(1, Number(bins[i]) || 0));
    points.push([padX + t * plotW, h - padBot - v * plotH]);
  }

  // Area fill gradient
  const grad = ctx.createLinearGradient(0, padTop, 0, h - padBot);
  grad.addColorStop(0, `${accentColor}66`);
  grad.addColorStop(1, `${accentColor}05`);

  ctx.beginPath();
  ctx.moveTo(points[0][0], h - padBot);
  for (let i = 0; i < points.length; i++) {
    ctx.lineTo(points[i][0], points[i][1]);
  }
  ctx.lineTo(points[points.length - 1][0], h - padBot);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Glowing stroke
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    if (i === 0) ctx.moveTo(points[i][0], points[i][1]);
    else ctx.lineTo(points[i][0], points[i][1]);
  }
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.6;
  ctx.shadowColor = accentColor;
  ctx.shadowBlur = 8;
  ctx.stroke();

  ctx.restore();
}
