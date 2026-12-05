/**
 * Feature 3: Orbital Trajectory & Phase-Space Web
 * Computes complex iteration trajectories, periodic cycle detection, and
 * finite-difference Lyapunov exponents, projecting onto the viewport or a
 * Phase-Space Radar inset during deep zooms.
 */

const BUILTIN_STEPS = {
  mandelbrot: (zx, zy, cx, ci) => [zx * zx - zy * zy + cx, 2 * zx * zy + ci],
  burning_ship: (zx, zy, cx, ci) => [
    zx * zx - zy * zy + cx,
    2 * Math.abs(zx) * Math.abs(zy) + ci,
  ],
  tricorn: (zx, zy, cx, ci) => [zx * zx - zy * zy + cx, -2 * zx * zy + ci],
  cubic: (zx, zy, cx, ci) => [
    zx * (zx * zx - 3 * zy * zy) + cx,
    zy * (3 * zx * zx - zy * zy) + ci,
  ],
  quartic: (zx, zy, cx, ci) => {
    const x2 = zx * zx - zy * zy;
    const y2 = 2 * zx * zy;
    return [x2 * x2 - y2 * y2 + cx, 2 * x2 * y2 + ci];
  },
  celtic: (zx, zy, cx, ci) => [Math.abs(zx * zx - zy * zy) + cx, 2 * zx * zy + ci],
  perp_ship: (zx, zy, cx, ci) => [
    zx * zx - zy * zy + cx,
    -2 * zx * Math.abs(zy) + ci,
  ],
  phoenix: (zx, zy, cx, ci, px, py, p) => [
    zx * zx - zy * zy + cx + p * px,
    2 * zx * zy + ci + p * py,
  ],
};

export class OrbitWebOverlay {
  /**
   * @param {HTMLCanvasElement|null} canvasEl
   */
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl ? canvasEl.getContext('2d') : null;
    this.viewport = {
      cxNum: -0.5,
      cyNum: 0,
      halfHeight: 1.5,
      width: canvasEl ? canvasEl.width || 800 : 800,
      height: canvasEl ? canvasEl.height || 600 : 600,
    };
  }

  /**
   * Update viewport parameters used for complex-to-screen projection.
   * @param {{ cxNum?: number, cyNum?: number, halfHeight?: number, width?: number, height?: number }} vp
   */
  setViewport({ cxNum, cyNum, halfHeight, width, height } = {}) {
    if (Number.isFinite(cxNum)) this.viewport.cxNum = cxNum;
    if (Number.isFinite(cyNum)) this.viewport.cyNum = cyNum;
    if (Number.isFinite(halfHeight) && halfHeight > 0) this.viewport.halfHeight = halfHeight;
    if (Number.isFinite(width) && width > 0) this.viewport.width = width;
    if (Number.isFinite(height) && height > 0) this.viewport.height = height;
  }

  /**
   * Compute an orbit trajectory, escape status, periodic cycle length, and Lyapunov exponent.
   * @param {object} opts
   * @returns {{ points: Array<[number, number]>, escaped: boolean, period: number|null, lyapunov: number }}
   */
  computeOrbit({
    formula = 'mandelbrot',
    cr = 0,
    ci = 0,
    maxSteps = 180,
    juliaMode = false,
    jx = 0,
    jy = 0,
    phoenixP = -0.5,
    customEval = null,
    paramP = 1.0,
  } = {}) {
    const cx = juliaMode ? jx : cr;
    const cy = juliaMode ? jy : ci;
    let zx = juliaMode ? cr : 0;
    let zy = juliaMode ? ci : 0;
    let prevX = 0;
    let prevY = 0;

    const builtin = BUILTIN_STEPS[formula] || BUILTIN_STEPS.mandelbrot;
    const step =
      typeof customEval === 'function'
        ? (x, y) => customEval(x, y, cx, cy, paramP)
        : (x, y, px, py) => builtin(x, y, cx, cy, px, py, phoenixP);

    const points = [[zx, zy]];
    let escaped = false;
    let period = null;
    let lyapSum = 0;
    let lyapCount = 0;
    const eps = 1e-6;

    for (let n = 0; n < maxSteps; n++) {
      const [nx, ny] = step(zx, zy, prevX, prevY);
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
        escaped = true;
        break;
      }

      // Finite-difference Lyapunov accumulation: ln(|f'(z_n)|)
      if (!(n === 0 && !juliaMode && zx === 0 && zy === 0)) {
        const [ex, ey] = step(zx + eps, zy, prevX, prevY);
        const deriv = Math.hypot(ex - nx, ey - ny) / eps;
        if (Number.isFinite(deriv)) {
          lyapSum += Math.log(Math.max(deriv, 1e-6));
          lyapCount++;
        }
      }

      prevX = zx;
      prevY = zy;
      zx = nx;
      zy = ny;
      points.push([zx, zy]);

      if (Math.hypot(zx, zy) > 64) {
        escaped = true;
        break;
      }

      // Periodic cycle check against recent orbit points
      const lookbackStart = Math.max(0, points.length - 1 - 64);
      for (let m = points.length - 2; m >= lookbackStart; m--) {
        const dx = zx - points[m][0];
        const dy = zy - points[m][1];
        if (dx * dx + dy * dy < 1e-8) {
          period = points.length - 1 - m;
          break;
        }
      }
      if (period !== null) break;
    }

    const lyapunov = lyapCount > 0 ? lyapSum / lyapCount : 0;
    return { points, escaped, period, lyapunov };
  }

  /**
   * Render pinned and live hover orbits onto the 2D overlay canvas.
   * Switches to a translucent Phase-Space Radar inset during deep zooms.
   * @param {object} opts
   * @returns {{ period: number|null, lyapunov: number, steps: number }}
   */
  render({ hoverOrbit = null, pinnedOrbits = [], viewport = null, isDeepZoom = null } = {}) {
    if (viewport) this.setViewport(viewport);

    const primary = hoverOrbit || (pinnedOrbits && pinnedOrbits[pinnedOrbits.length - 1]) || null;
    const summary = primary
      ? {
          period: primary.period ?? null,
          lyapunov: Number.isFinite(primary.lyapunov) ? primary.lyapunov : 0,
          steps: Math.max(0, (primary.points?.length || 1) - 1),
        }
      : { period: null, lyapunov: 0, steps: 0 };

    if (!this.ctx || !this.canvas) return summary;

    const { width, height, cxNum, cyNum, halfHeight } = this.viewport;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);

    const allOrbits = [];
    if (Array.isArray(pinnedOrbits)) {
      for (const orb of pinnedOrbits) {
        if (orb && Array.isArray(orb.points) && orb.points.length > 0) {
          allOrbits.push({ orbit: orb, isHover: false });
        }
      }
    }
    if (hoverOrbit && Array.isArray(hoverOrbit.points) && hoverOrbit.points.length > 0) {
      allOrbits.push({ orbit: hoverOrbit, isHover: true });
    }

    if (allOrbits.length === 0) return summary;

    const deep = typeof isDeepZoom === 'boolean' ? isDeepZoom : halfHeight <= 1e-5;

    if (!deep) {
      const scalePx = (height * 0.5) / halfHeight;
      const project = (x, y) => [
        width * 0.5 + (x - cxNum) * scalePx,
        height * 0.5 - (y - cyNum) * scalePx,
      ];
      for (const { orbit, isHover } of allOrbits) {
        this._drawProjectedOrbit(ctx, orbit, project, isHover);
      }
    } else {
      this._drawPhaseRadar(ctx, width, height, allOrbits);
    }

    return summary;
  }

  _drawProjectedOrbit(ctx, orbit, project, isHover) {
    const pts = orbit.points;
    if (!pts || pts.length === 0) return;

    const stroke = isHover ? '#22d3ee' : '#f472b6';
    const glow = isHover ? 'rgba(34, 211, 238, 0.55)' : 'rgba(244, 114, 182, 0.45)';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = glow;
    ctx.shadowBlur = isHover ? 10 : 6;
    ctx.strokeStyle = stroke;
    ctx.globalAlpha = isHover ? 0.92 : 0.72;
    ctx.lineWidth = isHover ? 1.75 : 1.25;

    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = project(pts[i][0], pts[i][1]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Step dots
    ctx.shadowBlur = 0;
    ctx.fillStyle = isHover ? '#a5f3fc' : '#fbcfe8';
    const limit = Math.min(pts.length, 90);
    for (let i = 1; i < limit; i++) {
      const [px, py] = project(pts[i][0], pts[i][1]);
      if (px < -10 || px > this.viewport.width + 10 || py < -10 || py > this.viewport.height + 10) {
        continue;
      }
      ctx.beginPath();
      ctx.arc(px, py, isHover ? 2.1 : 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Start marker (z_0)
    const [sx, sy] = project(pts[0][0], pts[0][1]);
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();

    // End marker (z_n)
    const last = pts[pts.length - 1];
    const [ex, ey] = project(last[0], last[1]);
    ctx.fillStyle = orbit.escaped ? '#fb7185' : '#fde047';
    ctx.beginPath();
    ctx.arc(ex, ey, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawPhaseRadar(ctx, width, height, allOrbits) {
    const boxSize = Math.min(168, Math.max(112, Math.floor(Math.min(width, height) * 0.24)));
    const padX = 16;
    const padY = Math.max(16, height - boxSize - 76);
    const cx = padX + boxSize * 0.5;
    const cy = padY + boxSize * 0.5;
    const range = 2.2;
    const scale = (boxSize * 0.46) / range;

    ctx.save();

    // Translucent radar card
    ctx.fillStyle = 'rgba(6, 12, 24, 0.72)';
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(padX, padY, boxSize, boxSize, 10);
    } else {
      ctx.rect(padX, padY, boxSize, boxSize);
    }
    ctx.fill();
    ctx.stroke();

    // Clip orbit drawing inside radar box
    ctx.beginPath();
    ctx.rect(padX + 2, padY + 2, boxSize - 4, boxSize - 4);
    ctx.clip();

    // Axes & r=2 escape circle
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.beginPath();
    ctx.moveTo(padX, cy);
    ctx.lineTo(padX + boxSize, cy);
    ctx.moveTo(cx, padY);
    ctx.lineTo(cx, padY + boxSize);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.0 * scale, 0, Math.PI * 2);
    ctx.stroke();

    const project = (x, y) => [cx + x * scale, cy - y * scale];

    for (const { orbit, isHover } of allOrbits) {
      const pts = orbit.points;
      ctx.strokeStyle = isHover ? 'rgba(34, 211, 238, 0.9)' : 'rgba(244, 114, 182, 0.65)';
      ctx.lineWidth = isHover ? 1.4 : 1.0;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = project(pts[i][0], pts[i][1]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      const last = pts[pts.length - 1];
      const [ex, ey] = project(last[0], last[1]);
      ctx.fillStyle = orbit.escaped ? '#fb7185' : '#fde047';
      ctx.beginPath();
      ctx.arc(ex, ey, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Label
    ctx.fillStyle = 'rgba(165, 243, 252, 0.8)';
    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('PHASE RADAR [-2.2,2.2]', padX + 8, padY + 14);

    ctx.restore();
  }
}
