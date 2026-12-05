/**
 * Feature 7: Autopilot "Beauty-Seeker" Infinite Zoom
 * Scores a downsampled WebGL iteration field for fractal boundary transitions
 * and high-gradient detail, then exponentially damps camera targets for
 * cinematic infinite zooming.
 */

export class BeautySeeker {
  constructor() {
    this.targetNx = 0;
    this.targetNy = 0;
    this.hasTarget = false;
    this.smoothing = 0.22;
  }

  /**
   * Reset smoothed target state (e.g. when jumping to a new landmark).
   */
  reset() {
    this.targetNx = 0;
    this.targetNy = 0;
    this.hasTarget = false;
  }

  /**
   * Analyze a WebGL FBO field (`readPixels` Float32Array) and return a damped
   * normalized screen offset `{ nx, ny, score }` in `[-0.5, 0.5]^2`.
   *
   * Note on WebGL FBO Y orientation:
   * `gl.readPixels` orders rows bottom-to-top, so `gy = 0` is the bottom of the
   * screen (`ny = -0.5`) and `gy = gridH - 1` is the top (`ny = +0.5`).
   * Thus `ny = (gy + 0.5) / gridH - 0.5` matches upward-positive complex Im(c).
   *
   * @param {Float32Array} fieldData
   * @param {number} gridW
   * @param {number} gridH
   * @returns {{ nx: number, ny: number, score: number }}
   */
  pickTarget(fieldData, gridW, gridH) {
    if (!fieldData || gridW < 6 || gridH < 6) {
      return { nx: 0, ny: 0, score: 0 };
    }

    let bestScore = -1;
    let bestGx = Math.floor(gridW * 0.5);
    let bestGy = Math.floor(gridH * 0.5);

    const offsets = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];

    for (let gy = 2; gy <= gridH - 3; gy++) {
      const rowOff = gy * gridW;
      const uy = (gy + 0.5) / gridH - 0.5;

      for (let gx = 2; gx <= gridW - 3; gx++) {
        const iter = fieldData[(rowOff + gx) * 4];
        const isEscaped = iter >= 0;

        let transitions = 0;
        let gradSum = 0;
        let escapedNeighbors = 0;

        for (let k = 0; k < 4; k++) {
          const nxIdx = ((gy + offsets[k][1]) * gridW + (gx + offsets[k][0])) * 4;
          const nIter = fieldData[nxIdx];
          const nEscaped = nIter >= 0;

          if (isEscaped !== nEscaped) {
            transitions++;
          }
          if (isEscaped && nEscaped) {
            gradSum += Math.abs(iter - nIter);
            escapedNeighbors++;
          } else if (nEscaped) {
            escapedNeighbors++;
          }
        }

        // Dead interior (no escaped neighbors) -> zero interest
        if (!isEscaped && transitions === 0) {
          continue;
        }

        let score = transitions * 18.0 + Math.min(gradSum, 120.0) * 1.15;

        // Reward deep filament complexity
        if (isEscaped) {
          score += Math.log1p(iter) * 2.4;
          // Penalize flat low-iteration exterior
          if (transitions === 0 && gradSum < 0.35 && iter < 12) {
            score *= 0.08;
          }
        } else if (escapedNeighbors > 0) {
          // Boundary interior cell adjacent to escaped tendrils
          score += 12.0;
        }

        // Mild center bias to prevent thrashing toward screen corners
        const ux = (gx + 0.5) / gridW - 0.5;
        const distFromCenter = Math.hypot(ux, uy);
        const centerBias = Math.max(0.35, 1.0 - 0.55 * distFromCenter);
        score *= centerBias;

        if (score > bestScore) {
          bestScore = score;
          bestGx = gx;
          bestGy = gy;
        }
      }
    }

    if (bestScore <= 0) {
      // Gently decay toward center if field is uniform
      this.targetNx *= 0.85;
      this.targetNy *= 0.85;
      return { nx: this.targetNx, ny: this.targetNy, score: 0 };
    }

    const rawNx = (bestGx + 0.5) / gridW - 0.5;
    // WebGL readPixels row 0 is the bottom of the screen, so gy increases upward
    const rawNy = (bestGy + 0.5) / gridH - 0.5;

    if (!this.hasTarget) {
      this.targetNx = rawNx;
      this.targetNy = rawNy;
      this.hasTarget = true;
    } else {
      const a = this.smoothing;
      this.targetNx += (rawNx - this.targetNx) * a;
      this.targetNy += (rawNy - this.targetNy) * a;
    }

    return {
      nx: this.targetNx,
      ny: this.targetNy,
      score: bestScore,
    };
  }
}
