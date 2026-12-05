/**
 * Web Worker for computing arbitrary-precision reference anchors and orbits
 * off the main UI/render thread.
 */

import { requiredBits } from '../math/bigfixed.js';
import { findBestAnchor, computeReferenceOrbit } from '../math/perturbation.js';

function parseBigIntCoord(val) {
  if (typeof val === 'bigint') return val;
  if (val == null || val === '') return 0n;
  return BigInt(val);
}

function parseOptionalBigInt(val) {
  if (val == null || val === '') return null;
  return typeof val === 'bigint' ? val : BigInt(val);
}

self.onmessage = (e) => {
  const {
    jobId,
    formula = 'mandelbrot',
    cxStr,
    cyStr,
    bits: reqBits,
    log2Zoom = 0,
    aspect = 1,
    maxIter = 512,
    juliaMode = false,
    jxStr,
    jyStr,
    phoenixP = -0.5,
    hintXStr,
    hintYStr,
    prevRxStr,
    prevRyStr,
  } = e.data;

  try {
    const bits = reqBits || requiredBits(log2Zoom);
    const cx = parseBigIntCoord(cxStr);
    const cy = parseBigIntCoord(cyStr);
    const jx = parseBigIntCoord(jxStr);
    const jy = parseBigIntCoord(jyStr);
    const hintX = parseOptionalBigInt(hintXStr);
    const hintY = parseOptionalBigInt(hintYStr);
    const prevRx = parseOptionalBigInt(prevRxStr);
    const prevRy = parseOptionalBigInt(prevRyStr);

    const { rx, ry } = findBestAnchor({
      formula,
      cx,
      cy,
      bits,
      log2Zoom,
      aspect,
      maxIter,
      juliaMode,
      jx,
      jy,
      phoenixP,
      hintX,
      hintY,
      prevRx,
      prevRy,
    });

    const { orbitData, orbitLen, escaped, finalIter } = computeReferenceOrbit({
      formula,
      cx: rx,
      cy: ry,
      bits,
      maxIter,
      juliaMode,
      jx,
      jy,
      phoenixP,
    });

    self.postMessage(
      {
        jobId,
        orbitData,
        orbitLen,
        rxStr: rx.toString(),
        ryStr: ry.toString(),
        bits,
        escaped,
        finalIter,
      },
      [orbitData.buffer]
    );
  } catch (err) {
    self.postMessage({
      jobId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
