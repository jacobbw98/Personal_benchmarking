(function (global) {
    "use strict";

    const FractalApp = (global.FractalApp = global.FractalApp || {});

    // -------------------------------------------------------------------------
    // 1. Curated Deep-Zoom Landmarks (arbitrary-precision boundary coordinates)
    // -------------------------------------------------------------------------
    const ABYSSAL_TIP_RE =
        "-1." +
        "99999999999999999999999999999999999999999999999999" +
        "99999999999999999999999999999999999999999999999999" +
        "99999999999999999999999999999999999999999999999999" +
        "99999999999999999999999999999999999999999999999999" +
        "75";

    const LANDMARKS = [
        {
            id: "seahorse-valley",
            name: "Seahorse Valley",
            description: "Classic intricate seahorse spiral tails bridging the main cardioid and period-2 bulb.",
            re: "-0.74529",
            im: "0.11307",
            zoomLog10: 3,
            formulaId: "mandelbrot",
            paletteId: "electric",
            maxIter: 400
        },
        {
            id: "elephant-trunk-spiral",
            name: "Elephant Trunk Spiral",
            description: "Swirling pachyderm trunks curled along the eastern cusp of the main cardioid.",
            re: "0.3007597002215155",
            im: "0.0201501598261248",
            zoomLog10: 5,
            formulaId: "mandelbrot",
            paletteId: "gold",
            maxIter: 600
        },
        {
            id: "needle-minibrot",
            name: "Needle Minibrot",
            description: "High-precision satellite Misiurewicz vortex along the western period-3 antenna.",
            re: "-1.770130689200233969326628339971676382878882",
            im: "0.0155524353644520950232937704894827668348569",
            zoomLog10: 18,
            formulaId: "mandelbrot",
            paletteId: "inferno",
            maxIter: 1200
        },
        {
            id: "double-spiral-abyss",
            name: "Double Spiral Abyss",
            description: "Self-similar Seahorse Valley Misiurewicz vortex at 1e45x magnification.",
            re: "-0.7480168188854011443236461562035171622723052016149270340575111454751",
            im: "0.13331521694797122937432127945625865694131019649550873915632090788199",
            zoomLog10: 45,
            formulaId: "mandelbrot",
            paletteId: "aurora",
            maxIter: 1600
        },
        {
            id: "deep-misiurewicz-filament",
            name: "Deep Misiurewicz Filament",
            description: "Exact M(4,1) spiral dendrite center above the period-3 rabbit at 1e110x.",
            re: "-0.1010963638456221610257854457386225654638054428262534838769311776607808407404705842748212198105167790334045319085567411939715461",
            im: "0.95628651080914150077109605772997743580983333651052917003431432150052465906571673252697841078733980720434447249264692843667524065",
            zoomLog10: 110,
            formulaId: "mandelbrot",
            paletteId: "cosmic",
            maxIter: 2000
        },
        {
            id: "abyssal-needle-tip",
            name: "Abyssal Needle Tip",
            description: "Extreme 1e200x plunge onto the -2 Misiurewicz needle tip and dendritic cascade.",
            re: ABYSSAL_TIP_RE,
            im: "0",
            zoomLog10: 200,
            formulaId: "mandelbrot",
            paletteId: "crimson",
            maxIter: 900
        },
        {
            id: "burning-ship-armada",
            name: "Burning Ship Armada",
            description: "Ghostly fleet of miniature burning ships along the western mast rigging.",
            re: "-1.762",
            im: "-0.028",
            zoomLog10: 4,
            formulaId: "burning_ship",
            paletteId: "ember",
            maxIter: 500
        },
        {
            id: "celtic-crown",
            name: "Celtic Crown",
            description: "Symmetric Celtic Mandelbrot knotwork along the upper crown filament.",
            re: "-0.8008474576271186",
            im: "0.5432203389830509",
            zoomLog10: 4,
            formulaId: "celtic",
            paletteId: "ocean",
            maxIter: 500
        }
    ];

    // -------------------------------------------------------------------------
    // Shared helpers (Decimal string math + Formulas evaluator adapter)
    // -------------------------------------------------------------------------
    function clamp(v, min, max) {
        if (!Number.isFinite(v)) return min;
        return v < min ? min : v > max ? max : v;
    }

    function toPlainDecimalString(value) {
        if (value === null || value === undefined) return "0";
        let s = typeof value === "string" ? value.trim() : String(value).trim();
        if (!s) return "0";

        let sign = "";
        if (s[0] === "-") {
            sign = "-";
            s = s.slice(1);
        } else if (s[0] === "+") {
            s = s.slice(1);
        }

        const eIdx = s.search(/[eE]/);
        let mantissa = eIdx >= 0 ? s.slice(0, eIdx) : s;
        const exp = eIdx >= 0 ? parseInt(s.slice(eIdx + 1), 10) : 0;
        if (!Number.isFinite(exp)) return "0";

        const dotIdx = mantissa.indexOf(".");
        let intPart = dotIdx >= 0 ? mantissa.slice(0, dotIdx) : mantissa;
        let fracPart = dotIdx >= 0 ? mantissa.slice(dotIdx + 1) : "";
        intPart = intPart.replace(/[^0-9]/g, "");
        fracPart = fracPart.replace(/[^0-9]/g, "");

        let digits = intPart + fracPart;
        if (!digits || /^0+$/.test(digits)) return "0";

        let pointPos = intPart.length + exp;
        if (pointPos <= 0) {
            digits = "0".repeat(-pointPos + 1) + digits;
            pointPos = 1;
        } else if (pointPos >= digits.length) {
            digits = digits + "0".repeat(pointPos - digits.length);
            pointPos = digits.length;
        }

        const outInt = digits.slice(0, pointPos).replace(/^0+(?=\d)/, "") || "0";
        const outFrac = digits.slice(pointPos).replace(/0+$/, "");
        return sign + (outFrac ? outInt + "." + outFrac : outInt);
    }

    function lerpDecimalStrings(a, b, t) {
        const sA = toPlainDecimalString(a);
        const sB = toPlainDecimalString(b);
        if (t <= 0) return sA;
        if (t >= 1) return sB;
        if (sA === sB) return sA;

        const parseParts = (str) => {
            const neg = str[0] === "-";
            const body = neg ? str.slice(1) : str;
            const dot = body.indexOf(".");
            return {
                neg,
                intP: dot >= 0 ? body.slice(0, dot) : body,
                fracP: dot >= 0 ? body.slice(dot + 1) : ""
            };
        };

        const pA = parseParts(sA);
        const pB = parseParts(sB);
        const fracLen = Math.min(Math.max(pA.fracP.length, pB.fracP.length) + 8, 300);

        const toScaledBigInt = (parts) => {
            const paddedFrac =
                parts.fracP.length >= fracLen
                    ? parts.fracP.slice(0, fracLen)
                    : parts.fracP + "0".repeat(fracLen - parts.fracP.length);
            const raw = BigInt(parts.intP + paddedFrac);
            return parts.neg ? -raw : raw;
        };

        const intA = toScaledBigInt(pA);
        const intB = toScaledBigInt(pB);
        const W_SCALE = 1000000000n;
        const wBig = BigInt(Math.round(clamp(t, 0, 1) * 1000000000));
        const res = intA + ((intB - intA) * wBig) / W_SCALE;

        if (res === 0n) return "0";
        const neg = res < 0n;
        const absStr = (neg ? -res : res).toString();
        const padded = absStr.padStart(fracLen + 1, "0");
        const splitIdx = padded.length - fracLen;
        const outInt = padded.slice(0, splitIdx);
        const outFrac = padded.slice(splitIdx).replace(/0+$/, "");
        return (neg ? "-" : "") + (outFrac ? outInt + "." + outFrac : outInt);
    }

    function fallbackStepEvaluator(formulaId) {
        if (formulaId === "burning_ship") {
            return function (zr, zi, cr, ci, out) {
                const azr = Math.abs(zr);
                const azi = Math.abs(zi);
                out[0] = azr * azr - azi * azi + cr;
                out[1] = 2 * azr * azi + ci;
                return out;
            };
        }
        if (formulaId === "celtic") {
            return function (zr, zi, cr, ci, out) {
                out[0] = Math.abs(zr * zr - zi * zi) + cr;
                out[1] = 2 * zr * zi + ci;
                return out;
            };
        }
        if (formulaId === "tricorn") {
            return function (zr, zi, cr, ci, out) {
                out[0] = zr * zr - zi * zi + cr;
                out[1] = -2 * zr * zi + ci;
                return out;
            };
        }
        return function (zr, zi, cr, ci, out) {
            out[0] = zr * zr - zi * zi + cr;
            out[1] = 2 * zr * zi + ci;
            return out;
        };
    }

    function resolveStepEvaluator(opts) {
        const Formulas = FractalApp.Formulas;
        let rawFn = null;
        if (Formulas && typeof Formulas.getStepEvaluator === "function") {
            try {
                if (Formulas.getStepEvaluator.length <= 1) {
                    rawFn = Formulas.getStepEvaluator(opts);
                } else {
                    rawFn = Formulas.getStepEvaluator(
                        opts.formulaId,
                        opts.customExpr,
                        opts.morphFormulaId,
                        opts.morphCustomExpr,
                        opts.morphAlpha,
                        opts.param,
                        opts.time
                    );
                }
            } catch (_e) {
                rawFn = null;
            }
        }

        if (typeof rawFn !== "function") {
            return fallbackStepEvaluator(opts && opts.formulaId);
        }

        // Probe return convention once so caller always gets [nx, ny] in `out`
        const probeOut = [0, 0];
        let mode = "array_out";
        try {
            const ret = rawFn(0.1, 0.2, 0.25, -0.1, probeOut);
            if (Array.isArray(ret)) {
                mode = "array_ret";
            } else if (ret && typeof ret === "object") {
                if ("zr" in ret && "zi" in ret) mode = "obj_z";
                else if ("re" in ret && "im" in ret) mode = "obj_re";
                else if ("x" in ret && "y" in ret) mode = "obj_xy";
            }
        } catch (_e) {
            return fallbackStepEvaluator(opts && opts.formulaId);
        }

        if (mode === "array_ret") {
            return function (zr, zi, cr, ci, out) {
                const res = rawFn(zr, zi, cr, ci, out);
                out[0] = res[0];
                out[1] = res[1];
                return out;
            };
        }
        if (mode === "obj_z") {
            return function (zr, zi, cr, ci, out) {
                const res = rawFn(zr, zi, cr, ci, out);
                out[0] = res.zr;
                out[1] = res.zi;
                return out;
            };
        }
        if (mode === "obj_re") {
            return function (zr, zi, cr, ci, out) {
                const res = rawFn(zr, zi, cr, ci, out);
                out[0] = res.re;
                out[1] = res.im;
                return out;
            };
        }
        if (mode === "obj_xy") {
            return function (zr, zi, cr, ci, out) {
                const res = rawFn(zr, zi, cr, ci, out);
                out[0] = res.x;
                out[1] = res.y;
                return out;
            };
        }
        return rawFn;
    }

    function toNumberSafe(v, fallback) {
        if (typeof v === "number") return Number.isFinite(v) ? v : fallback;
        if (v !== null && v !== undefined) {
            const n = Number(typeof v === "string" ? v : v.toString());
            if (Number.isFinite(n)) return n;
        }
        return fallback;
    }

    // -------------------------------------------------------------------------
    // 2. OrbitOverlay
    // -------------------------------------------------------------------------
    class OrbitOverlay {
        constructor(canvas) {
            this.canvas = canvas || null;
            this.ctx = this.canvas ? this.canvas.getContext("2d") : null;
        }

        traceAndDraw(opts) {
            const o = opts || {};
            const maxSteps = clamp(Math.floor(o.maxSteps || 128), 1, 128);
            const stepFn = resolveStepEvaluator({
                formulaId: o.formulaId || "mandelbrot",
                customExpr: o.customExpr || "",
                morphFormulaId: o.morphFormulaId || "",
                morphCustomExpr: o.morphCustomExpr || "",
                morphAlpha: toNumberSafe(o.morphAlpha, 0),
                param: toNumberSafe(o.param, 0),
                time: toNumberSafe(o.time, 0)
            });

            let zr = toNumberSafe(o.zr, 0);
            let zi = toNumberSafe(o.zi, 0);
            const cr = toNumberSafe(o.cr, 0);
            const ci = toNumberSafe(o.ci, 0);

            const points = [[zr, zi]];
            const out = [0, 0];
            const derivOut = [0, 0];
            const eps = 1e-6;

            let escaped = false;
            let escapeIter = -1;
            let lyapunovSum = 0;
            let lyapunovCount = 0;

            for (let i = 0; i < maxSteps - 1; i++) {
                // Estimate local |f'(z)| via finite difference for general formula support
                stepFn(zr + eps, zi, cr, ci, derivOut);
                const dxBase = derivOut[0];
                const dyBase = derivOut[1];

                stepFn(zr, zi, cr, ci, out);
                const nzr = out[0];
                const nzi = out[1];

                if (!Number.isFinite(nzr) || !Number.isFinite(nzi)) {
                    escaped = true;
                    if (escapeIter === -1) escapeIter = i + 1;
                    break;
                }

                const derivMag = Math.hypot(dxBase - nzr, dyBase - nzi) / eps;
                if (Number.isFinite(derivMag) && derivMag > 1e-12) {
                    lyapunovSum += Math.log(derivMag);
                    lyapunovCount++;
                }

                zr = nzr;
                zi = nzi;
                points.push([zr, zi]);

                const r2 = zr * zr + zi * zi;
                if (r2 > 4 && escapeIter === -1) {
                    escapeIter = i + 1;
                }
                if (r2 > 256) {
                    escaped = true;
                    break;
                }
            }

            if (!escaped && escapeIter !== -1) {
                const last = points[points.length - 1];
                if (last[0] * last[0] + last[1] * last[1] > 4) {
                    escaped = true;
                }
            }

            // Brent's cycle detection on the computed orbit points
            let period = 0;
            let cycleStart = -1;
            if (!escaped && points.length >= 4) {
                const tolSq = 1e-10; // 1e-5 distance tolerance
                let power = 1;
                let lam = 1;
                let tortoise = 0;
                let hare = 1;

                while (hare < points.length) {
                    const dx = points[tortoise][0] - points[hare][0];
                    const dy = points[tortoise][1] - points[hare][1];
                    if (dx * dx + dy * dy <= tolSq) {
                        break;
                    }
                    if (power === lam) {
                        tortoise = hare;
                        power *= 2;
                        lam = 0;
                    }
                    hare++;
                    lam++;
                }

                if (hare < points.length) {
                    period = lam;
                    let mu = 0;
                    tortoise = 0;
                    hare = period;
                    while (hare < points.length) {
                        const dx = points[tortoise][0] - points[hare][0];
                        const dy = points[tortoise][1] - points[hare][1];
                        if (dx * dx + dy * dy <= tolSq) {
                            break;
                        }
                        tortoise++;
                        hare++;
                        mu++;
                    }
                    cycleStart = mu;
                }
            }

            const lyapunov = lyapunovCount > 0 ? lyapunovSum / lyapunovCount : 0;
            const result = {
                points,
                period,
                cycleStart,
                escaped,
                escapeIter,
                lyapunov
            };

            if (o.drawOverlay && this.ctx && this.canvas) {
                this._draw(result, o);
            }

            return result;
        }

        _draw(result, o) {
            const ctx = this.ctx;
            const canvas = this.canvas;
            const cw = canvas.width || o.canvasWidth || 800;
            const ch = canvas.height || o.canvasHeight || 600;
            if (cw <= 0 || ch <= 0) return;

            ctx.save();
            ctx.clearRect(0, 0, cw, ch);

            const viewHalfHeight = toNumberSafe(o.viewHalfHeight, 1.5);
            const safeHalfH = viewHalfHeight > 0 ? viewHalfHeight : 1.5;
            const aspect = (o.canvasWidth || cw) / Math.max(1, o.canvasHeight || ch);
            const viewHalfWidth = safeHalfH * aspect;
            const centerRe = toNumberSafe(o.viewCenterRe, 0);
            const centerIm = toNumberSafe(o.viewCenterIm, 0);

            const toScreenX = (re) => ((re - centerRe) / viewHalfWidth) * (cw * 0.5) + cw * 0.5;
            const toScreenY = (im) => ((centerIm - im) / safeHalfH) * (ch * 0.5) + ch * 0.5;

            const pts = result.points;
            const screenPts = new Array(pts.length);
            for (let i = 0; i < pts.length; i++) {
                screenPts[i] = [toScreenX(pts[i][0]), toScreenY(pts[i][1])];
            }

            // Glowing cyan-to-gold connecting segments
            if (screenPts.length >= 2) {
                ctx.lineCap = "round";
                ctx.lineJoin = "round";
                for (let i = 0; i < screenPts.length - 1; i++) {
                    const p0 = screenPts[i];
                    const p1 = screenPts[i + 1];
                    if (
                        !Number.isFinite(p0[0]) ||
                        !Number.isFinite(p0[1]) ||
                        !Number.isFinite(p1[0]) ||
                        !Number.isFinite(p1[1])
                    ) {
                        continue;
                    }
                    const frac = i / Math.max(1, screenPts.length - 2);
                    const r = Math.round(56 + frac * (255 - 56));
                    const g = Math.round(242 + frac * (209 - 242));
                    const b = Math.round(255 + frac * (102 - 255));
                    const alpha = Math.max(0.18, 0.92 - frac * 0.45);

                    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
                    ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.75)`;
                    ctx.shadowBlur = 8;
                    ctx.lineWidth = Math.max(1.2, 2.4 - frac * 1.1);

                    ctx.beginPath();
                    ctx.moveTo(p0[0], p0[1]);
                    ctx.lineTo(p1[0], p1[1]);
                    ctx.stroke();
                }
            }

            // Vertex markers
            ctx.shadowBlur = 6;
            for (let i = 0; i < screenPts.length; i++) {
                const sp = screenPts[i];
                if (!Number.isFinite(sp[0]) || !Number.isFinite(sp[1])) continue;
                const isFirst = i === 0;
                ctx.fillStyle = isFirst ? "#38f2ff" : "#ffd166";
                ctx.shadowColor = isFirst ? "#38f2ff" : "#ffd166";
                ctx.beginPath();
                ctx.arc(sp[0], sp[1], isFirst ? 4.5 : 2.3, 0, Math.PI * 2);
                ctx.fill();
            }

            // Cycle highlight polygon when periodic attractor is detected
            if (result.period > 0 && result.cycleStart >= 0) {
                const cStart = result.cycleStart;
                const cEnd = Math.min(screenPts.length, cStart + result.period);
                if (cEnd > cStart) {
                    ctx.strokeStyle = "#ffd166";
                    ctx.shadowColor = "#ffd166";
                    ctx.shadowBlur = 14;
                    ctx.lineWidth = 2.6;
                    if (result.period === 1) {
                        const fp = screenPts[cStart];
                        ctx.beginPath();
                        ctx.arc(fp[0], fp[1], 9, 0, Math.PI * 2);
                        ctx.stroke();
                    } else {
                        ctx.beginPath();
                        ctx.moveTo(screenPts[cStart][0], screenPts[cStart][1]);
                        for (let i = cStart + 1; i < cEnd; i++) {
                            ctx.lineTo(screenPts[i][0], screenPts[i][1]);
                        }
                        ctx.closePath();
                        ctx.stroke();
                    }
                }
            }

            // Crisp telemetry pill
            const dpr = Math.max(1, cw / Math.max(1, o.canvasWidth || cw));
            const fontSize = Math.round(12 * dpr);
            const padX = 12 * dpr;
            const padY = 8 * dpr;
            const statusText = result.escaped
                ? `Escaped @ ${result.escapeIter}`
                : result.period > 0
                ? `Cycle Period ${result.period} (mu=${result.cycleStart})`
                : `Bounded (${pts.length} steps)`;
            const lyapText = `Lyapunov ${result.lyapunov >= 0 ? "+" : ""}${result.lyapunov.toFixed(3)}`;
            const label = `${statusText}  |  ${lyapText}`;

            ctx.shadowBlur = 0;
            ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            const metrics = ctx.measureText(label);
            const boxW = metrics.width + padX * 2;
            const boxH = fontSize + padY * 2;
            const boxX = 14 * dpr;
            const boxY = ch - boxH - 14 * dpr;

            ctx.fillStyle = "rgba(8, 12, 22, 0.78)";
            ctx.strokeStyle = result.escaped
                ? "rgba(56, 242, 255, 0.55)"
                : "rgba(255, 209, 102, 0.65)";
            ctx.lineWidth = 1.2 * dpr;
            ctx.beginPath();
            if (typeof ctx.roundRect === "function") {
                ctx.roundRect(boxX, boxY, boxW, boxH, 8 * dpr);
            } else {
                ctx.rect(boxX, boxY, boxW, boxH);
            }
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = "#e8f4ff";
            ctx.textBaseline = "middle";
            ctx.fillText(label, boxX + padX, boxY + boxH * 0.5);

            ctx.restore();
        }
    }

    // -------------------------------------------------------------------------
    // 3. ZoomAutopilot
    // -------------------------------------------------------------------------
    class ZoomAutopilot {
        constructor() {
            this._velRe = 0;
            this._velIm = 0;
        }

        step(dt, state, renderer, computeEval) {
            const safeDt = clamp(toNumberSafe(dt, 0.016), 0, 0.25);
            const st = state || {};
            const zoomLog10 = toNumberSafe(st.zoomLog10, 0);
            const speed = clamp(toNumberSafe(st.autopilotSpeed ?? st.speed, 0.35), 0.02, 3.0);

            let targetFracRe = 0;
            let targetFracIm = 0;

            if (zoomLog10 < 11) {
                const centerRe = toNumberSafe(st.centerRe, -0.5);
                const centerIm = toNumberSafe(st.centerIm, 0);
                const viewHalfHeight = toNumberSafe(
                    st.viewHalfHeight,
                    Math.pow(10, -zoomLog10)
                );
                const maxIter = clamp(Math.floor(toNumberSafe(st.maxIter, 256)), 64, 1500);
                const isJulia = Boolean(st.isJulia);
                const juliaRe = toNumberSafe(st.juliaRe, -0.7);
                const juliaIm = toNumberSafe(st.juliaIm, 0.27015);

                const evalEscape =
                    typeof computeEval === "function"
                        ? computeEval
                        : this._buildShallowEvaluator(st, maxIter, isJulia, juliaRe, juliaIm);

                const ringCount = 16;
                const probeRadius = 0.35 * viewHalfHeight;
                const microEps = 0.035 * viewHalfHeight;
                const scores = new Float64Array(ringCount);
                const ringVals = new Float64Array(ringCount);

                for (let k = 0; k < ringCount; k++) {
                    const ang = (Math.PI * 2 * k) / ringCount;
                    const cosA = Math.cos(ang);
                    const sinA = Math.sin(ang);
                    const px = centerRe + cosA * probeRadius;
                    const py = centerIm + sinA * probeRadius;

                    const e0 = evalEscape(px, py);
                    const e1 = evalEscape(px + microEps, py);
                    const e2 = evalEscape(px, py + microEps);
                    const e3 = evalEscape(px - microEps, py);
                    const e4 = evalEscape(px, py - microEps);

                    const mean = (e0 + e1 + e2 + e3 + e4) * 0.2;
                    const variance =
                        ((e0 - mean) ** 2 +
                            (e1 - mean) ** 2 +
                            (e2 - mean) ** 2 +
                            (e3 - mean) ** 2 +
                            (e4 - mean) ** 2) *
                        0.2;
                    // Reward boundary straddling (mix of interior and exterior) + local contrast
                    const hasInt =
                        e0 >= maxIter || e1 >= maxIter || e2 >= maxIter || e3 >= maxIter || e4 >= maxIter;
                    const hasExt =
                        e0 < maxIter || e1 < maxIter || e2 < maxIter || e3 < maxIter || e4 < maxIter;
                    const boundaryBonus = hasInt && hasExt ? maxIter * 1.5 : 0;

                    ringVals[k] = e0;
                    scores[k] = Math.sqrt(variance) + boundaryBonus;
                }

                // Combine micro-variance with ring-neighbor escape gradient
                let bestIdx = -1;
                let bestScore = -1;
                let sumX = 0;
                let sumY = 0;
                let weightSum = 0;

                for (let k = 0; k < ringCount; k++) {
                    const prev = ringVals[(k + ringCount - 1) % ringCount];
                    const next = ringVals[(k + 1) % ringCount];
                    const ringDiff = Math.abs(ringVals[k] - prev) + Math.abs(ringVals[k] - next);
                    const total = scores[k] + ringDiff * 0.65;
                    if (total > bestScore) {
                        bestScore = total;
                        bestIdx = k;
                    }
                    const ang = (Math.PI * 2 * k) / ringCount;
                    sumX += Math.cos(ang) * total;
                    sumY += Math.sin(ang) * total;
                    weightSum += total;
                }

                if (bestScore > 0.25 && weightSum > 0) {
                    const ang = (Math.PI * 2 * bestIdx) / ringCount;
                    const vecX = sumX / weightSum;
                    const vecY = sumY / weightSum;
                    // Blend peak sector direction with weighted contrast vector
                    targetFracRe = (Math.cos(ang) * 0.65 + vecX * 0.35) * 0.35;
                    targetFracIm = (Math.sin(ang) * 0.65 + vecY * 0.35) * 0.35;
                }
            } else if (renderer && typeof renderer.sampleLuminanceGrid === "function") {
                const gridSize = 32;
                const grid = renderer.sampleLuminanceGrid(gridSize);
                if (grid && grid.length >= gridSize * gridSize) {
                    // Divide 32x32 grid into 8x8 sectors (4x4 grid of sectors) or 3x3 inner ring
                    let bestScore = -1;
                    let bestDx = 0;
                    let bestDy = 0;
                    const half = (gridSize - 1) * 0.5;

                    for (let sy = 1; sy < gridSize - 1; sy += 2) {
                        for (let sx = 1; sx < gridSize - 1; sx += 2) {
                            let localGrad = 0;
                            let sum = 0;
                            let sumSq = 0;
                            let count = 0;
                            for (let dy = -1; dy <= 1; dy++) {
                                for (let dx = -1; dx <= 1; dx++) {
                                    const x = sx + dx;
                                    const y = sy + dy;
                                    const v = grid[y * gridSize + x];
                                    const vx = grid[y * gridSize + Math.min(gridSize - 1, x + 1)];
                                    const vy = grid[Math.min(gridSize - 1, y + 1) * gridSize + x];
                                    localGrad += Math.abs(v - vx) + Math.abs(v - vy);
                                    sum += v;
                                    sumSq += v * v;
                                    count++;
                                }
                            }
                            const mean = sum / count;
                            const variance = Math.max(0, sumSq / count - mean * mean);
                            // Gentle center bias prevents chasing distant corners endlessly
                            const nx = (sx - half) / half;
                            const ny = (half - sy) / half; // +Im is up on screen
                            const distNorm = Math.hypot(nx, ny);
                            const centerWeight = 1.15 - 0.35 * clamp(distNorm, 0, 1);
                            const score = (localGrad + Math.sqrt(variance) * 3.0) * centerWeight;
                            if (score > bestScore) {
                                bestScore = score;
                                bestDx = nx;
                                bestDy = ny;
                            }
                        }
                    }

                    if (bestScore > 0.01) {
                        targetFracRe = bestDx * 0.45;
                        targetFracIm = bestDy * 0.45;
                    }
                }
            }

            // Exponential velocity smoothing for graceful camera steering
            const smooth = 1 - Math.exp(-3.2 * safeDt);
            this._velRe += (targetFracRe - this._velRe) * smooth;
            this._velIm += (targetFracIm - this._velIm) * smooth;

            return {
                deltaReFraction: this._velRe * safeDt * 1.4,
                deltaImFraction: this._velIm * safeDt * 1.4,
                zoomDeltaLog10: speed * safeDt
            };
        }

        _buildShallowEvaluator(st, maxIter, isJulia, juliaRe, juliaIm) {
            const stepFn = resolveStepEvaluator({
                formulaId: st.formulaId || "mandelbrot",
                customExpr: st.customExpr || "",
                morphFormulaId: st.morphFormulaId || "",
                morphCustomExpr: st.morphCustomExpr || "",
                morphAlpha: toNumberSafe(st.morphAlpha, 0),
                param: toNumberSafe(st.param, 0),
                time: toNumberSafe(st.time, 0)
            });
            const out = [0, 0];

            return function (px, py) {
                let zr = isJulia ? px : 0;
                let zi = isJulia ? py : 0;
                const cr = isJulia ? juliaRe : px;
                const ci = isJulia ? juliaIm : py;

                for (let i = 0; i < maxIter; i++) {
                    const r2 = zr * zr + zi * zi;
                    if (r2 > 16) {
                        const logZn = Math.log(r2) * 0.5;
                        const nu = Math.log(Math.max(1e-6, logZn / Math.LN2)) / Math.LN2;
                        return i + 1 - clamp(nu, -1, 1);
                    }
                    stepFn(zr, zi, cr, ci, out);
                    zr = out[0];
                    zi = out[1];
                    if (!Number.isFinite(zr) || !Number.isFinite(zi)) {
                        return i;
                    }
                }
                return maxIter;
            };
        }
    }

    const defaultAutopilot = new ZoomAutopilot();
    ZoomAutopilot.step = function (dt, state, renderer, computeEval) {
        return defaultAutopilot.step(dt, state, renderer, computeEval);
    };

    // -------------------------------------------------------------------------
    // 4. NebulabrotEngine
    // -------------------------------------------------------------------------
    class NebulabrotEngine {
        constructor(canvas) {
            this.canvas = canvas || null;
            this.ctx = this.canvas ? this.canvas.getContext("2d") : null;
            this.width = this.canvas ? Math.max(1, this.canvas.width || 800) : 800;
            this.height = this.canvas ? Math.max(1, this.canvas.height || 600) : 600;

            this.centerRe = -0.5;
            this.centerIm = 0;
            this.viewHalfHeight = 1.5;
            this.formulaId = "mandelbrot";

            this.maxR = 600;
            this.maxG = 200;
            this.maxB = 60;

            this.hits = new Float32Array(this.width * this.height * 3);
            this.imageData = this.ctx ? this.ctx.createImageData(this.width, this.height) : null;
            this.orbitBuf = new Float64Array(this.maxR * 2);

            this.batchCount = 0;
            this.totalSamples = 0;
            this.opacity = 0.75;
            this.blendMode = "screen";

            this._applyStyle();
        }

        _syncBufferSize() {
            if (!this.canvas) return;
            const cw = Math.max(1, this.canvas.width || 800);
            const ch = Math.max(1, this.canvas.height || 600);
            if (cw !== this.width || ch !== this.height) {
                this.width = cw;
                this.height = ch;
                this.hits = new Float32Array(cw * ch * 3);
                this.imageData = this.ctx ? this.ctx.createImageData(cw, ch) : null;
                this.batchCount = 0;
                this.totalSamples = 0;
            }
        }

        _applyStyle() {
            if (!this.canvas || !this.canvas.style) return;
            this.canvas.style.opacity = String(this.opacity);
            if (this.blendMode === "lighter") {
                const supportsPlus =
                    typeof global.CSS !== "undefined" &&
                    typeof global.CSS.supports === "function" &&
                    global.CSS.supports("mix-blend-mode", "plus-lighter");
                this.canvas.style.mixBlendMode = supportsPlus ? "plus-lighter" : "screen";
            } else {
                this.canvas.style.mixBlendMode = this.blendMode;
            }
        }

        reset(viewBoundsOrCenterRe, centerImNum, viewHalfHeightNum, formulaId) {
            if (viewBoundsOrCenterRe && typeof viewBoundsOrCenterRe === "object") {
                this.centerRe = toNumberSafe(viewBoundsOrCenterRe.centerRe, -0.5);
                this.centerIm = toNumberSafe(viewBoundsOrCenterRe.centerIm, 0);
                this.viewHalfHeight = Math.max(
                    1e-12,
                    toNumberSafe(viewBoundsOrCenterRe.viewHalfHeight, 1.5)
                );
                this.formulaId = viewBoundsOrCenterRe.formulaId || "mandelbrot";
            } else {
                this.centerRe = toNumberSafe(viewBoundsOrCenterRe, -0.5);
                this.centerIm = toNumberSafe(centerImNum, 0);
                this.viewHalfHeight = Math.max(1e-12, toNumberSafe(viewHalfHeightNum, 1.5));
                this.formulaId = formulaId || "mandelbrot";
            }

            this._syncBufferSize();
            this.hits.fill(0);
            this.batchCount = 0;
            this.totalSamples = 0;
            if (this.ctx) {
                this.ctx.clearRect(0, 0, this.width, this.height);
            }
        }

        setOpacity(v) {
            this.opacity = clamp(toNumberSafe(v, 0.75), 0, 1);
            this._applyStyle();
        }

        setBlendMode(mode) {
            if (mode === "screen" || mode === "lighter" || mode === "normal") {
                this.blendMode = mode;
                this._applyStyle();
            }
        }

        stepBatch(samplesCount = 4000, isActive = true) {
            if (!isActive || !this.ctx) return;
            this._syncBufferSize();

            const w = this.width;
            const h = this.height;
            const aspect = w / h;
            const halfH = this.viewHalfHeight;
            const halfW = halfH * aspect;
            const minRe = this.centerRe - halfW;
            const maxRe = this.centerRe + halfW;
            const minIm = this.centerIm - halfH;
            const maxIm = this.centerIm + halfH;
            const invSpanRe = w / (maxRe - minRe);
            const invSpanIm = h / (maxIm - minIm);

            const isMandelbrot = this.formulaId === "mandelbrot";
            const isBurningShip = this.formulaId === "burning_ship";
            const isCeltic = this.formulaId === "celtic";
            const stepFn =
                isMandelbrot || isBurningShip || isCeltic
                    ? null
                    : resolveStepEvaluator({ formulaId: this.formulaId });

            const hits = this.hits;
            const orbit = this.orbitBuf;
            const maxR = this.maxR;
            const maxG = this.maxG;
            const maxB = this.maxB;
            const out = [0, 0];
            const samples = Math.max(1, Math.floor(samplesCount));

            // Bias 25% of samples near current view when zoomed in, 75% across main fractal body
            const zoomed = halfH < 0.8;

            for (let s = 0; s < samples; s++) {
                let cr, ci;
                if (zoomed && (s & 3) === 0) {
                    cr = this.centerRe + (Math.random() * 2 - 1) * halfW * 2.5;
                    ci = this.centerIm + (Math.random() * 2 - 1) * halfH * 2.5;
                } else {
                    cr = -2.2 + Math.random() * 3.4;
                    ci = -1.5 + Math.random() * 3.0;
                }

                // Fast Mandelbrot cardioid & period-2 bulb interior rejection
                if (isMandelbrot) {
                    const pr = cr + 1.0;
                    if (pr * pr + ci * ci < 0.0625) continue;
                    const qr = cr - 0.25;
                    const q = qr * qr + ci * ci;
                    if (q * (q + qr) < 0.25 * ci * ci) continue;
                }

                let zr = 0;
                let zi = 0;
                let escIter = -1;

                for (let it = 0; it < maxR; it++) {
                    const zr2 = zr * zr;
                    const zi2 = zi * zi;
                    if (zr2 + zi2 > 4.0) {
                        escIter = it;
                        break;
                    }
                    if (isMandelbrot) {
                        zi = 2 * zr * zi + ci;
                        zr = zr2 - zi2 + cr;
                    } else if (isBurningShip) {
                        zi = 2 * Math.abs(zr) * Math.abs(zi) + ci;
                        zr = zr2 - zi2 + cr;
                    } else if (isCeltic) {
                        zi = 2 * zr * zi + ci;
                        zr = Math.abs(zr2 - zi2) + cr;
                    } else {
                        stepFn(zr, zi, cr, ci, out);
                        zr = out[0];
                        zi = out[1];
                    }
                    orbit[it * 2] = zr;
                    orbit[it * 2 + 1] = zi;
                }

                // Skip non-escaping and ultra-short trivial escapes (< 8)
                if (escIter < 8) continue;

                const addR = escIter <= maxR ? 1 : 0;
                const addG = escIter <= maxG ? 1 : 0;
                const addB = escIter <= maxB ? 1 : 0;

                for (let it = 1; it < escIter; it++) {
                    const ozr = orbit[it * 2];
                    const ozi = orbit[it * 2 + 1];
                    const px = Math.floor((ozr - minRe) * invSpanRe);
                    const py = Math.floor((maxIm - ozi) * invSpanIm);
                    if (px >= 0 && px < w && py >= 0 && py < h) {
                        const base = (py * w + px) * 3;
                        hits[base] += addR;
                        hits[base + 1] += addG;
                        hits[base + 2] += addB;
                    }
                }
            }

            this.batchCount++;
            this.totalSamples += samples;

            if (this.batchCount === 1 || this.batchCount % 3 === 0) {
                this._renderImageData();
            }
        }

        _renderImageData() {
            if (!this.ctx || !this.imageData) return;
            const hits = this.hits;
            const len = this.width * this.height;
            const data = this.imageData.data;

            let maxRHit = 1;
            let maxGHit = 1;
            let maxBHit = 1;
            for (let i = 0; i < len; i++) {
                const idx = i * 3;
                if (hits[idx] > maxRHit) maxRHit = hits[idx];
                if (hits[idx + 1] > maxGHit) maxGHit = hits[idx + 1];
                if (hits[idx + 2] > maxBHit) maxBHit = hits[idx + 2];
            }

            const invLogR = 1 / Math.log1p(maxRHit);
            const invLogG = 1 / Math.log1p(maxGHit);
            const invLogB = 1 / Math.log1p(maxBHit);

            for (let i = 0; i < len; i++) {
                const hIdx = i * 3;
                const pIdx = i * 4;
                const rVal = hits[hIdx];
                const gVal = hits[hIdx + 1];
                const bVal = hits[hIdx + 2];

                const rNorm = rVal > 0 ? Math.pow(Math.log1p(rVal) * invLogR, 0.85) : 0;
                const gNorm = gVal > 0 ? Math.pow(Math.log1p(gVal) * invLogG, 0.85) : 0;
                const bNorm = bVal > 0 ? Math.pow(Math.log1p(bVal) * invLogB, 0.85) : 0;

                const lum = Math.max(rNorm, gNorm, bNorm);
                data[pIdx] = Math.min(255, Math.round(rNorm * 255));
                data[pIdx + 1] = Math.min(255, Math.round(gNorm * 255));
                data[pIdx + 2] = Math.min(255, Math.round(bNorm * 255));
                data[pIdx + 3] = Math.min(255, Math.round(lum * 255));
            }

            this.ctx.putImageData(this.imageData, 0, 0);
        }
    }

    // -------------------------------------------------------------------------
    // 5. CinemaSequencer (Keyframes, URL Hash State, Snapshot & Video)
    // -------------------------------------------------------------------------
    class CinemaSequencer {
        constructor() {
            this._keyframes = [];
            this._duration = 12;
            this._elapsed = 0;
            this._playing = false;

            this._recorder = null;
            this._recordedChunks = [];
            this._onRecordingStop = null;
        }

        addKeyframe(stateSnapshot) {
            if (!stateSnapshot || typeof stateSnapshot !== "object") return;
            this._keyframes.push({
                centerRe: toPlainDecimalString(stateSnapshot.centerRe),
                centerIm: toPlainDecimalString(stateSnapshot.centerIm),
                zoomLog10: toNumberSafe(stateSnapshot.zoomLog10, 0),
                param: toNumberSafe(stateSnapshot.param, 0),
                morphAlpha: toNumberSafe(stateSnapshot.morphAlpha, 0),
                lightAzimuth: toNumberSafe(stateSnapshot.lightAzimuth, 0.785),
                paletteOffset: toNumberSafe(stateSnapshot.paletteOffset, 0)
            });
        }

        removeKeyframe(index) {
            if (index >= 0 && index < this._keyframes.length) {
                this._keyframes.splice(index, 1);
                if (this._keyframes.length < 2) {
                    this._playing = false;
                }
            }
        }

        clear() {
            this._keyframes = [];
            this._elapsed = 0;
            this._playing = false;
        }

        getKeyframes() {
            return this._keyframes.map((k) => ({ ...k }));
        }

        setDuration(sec) {
            this._duration = Math.max(0.5, toNumberSafe(sec, 12));
        }

        play() {
            if (this._keyframes.length === 0) return false;
            if (this._elapsed >= this._duration) {
                this._elapsed = 0;
            }
            this._playing = true;
            return true;
        }

        stop() {
            this._playing = false;
        }

        isPlaying() {
            return this._playing;
        }

        step(dt) {
            if (this._keyframes.length === 0) return null;
            if (this._keyframes.length === 1) {
                this._playing = false;
                return { ...this._keyframes[0] };
            }

            if (this._playing) {
                const safeDt = clamp(toNumberSafe(dt, 0), 0, 0.25);
                this._elapsed += safeDt;
                if (this._elapsed >= this._duration) {
                    this._elapsed = this._duration;
                    this._playing = false;
                }
            }

            const totalSegs = this._keyframes.length - 1;
            const globalT = clamp(this._elapsed / this._duration, 0, 1);
            const scaled = globalT * totalSegs;
            const segIdx = Math.min(totalSegs - 1, Math.floor(scaled));
            const localT = scaled - segIdx;
            // Smoothstep easing per segment
            const u = localT * localT * (3 - 2 * localT);

            const kfA = this._keyframes[segIdx];
            const kfB = this._keyframes[segIdx + 1];

            const zoomLog10 = kfA.zoomLog10 + (kfB.zoomLog10 - kfA.zoomLog10) * u;

            // Exponential zoom-weighted center interpolation avoids drifting off-target during deep dives
            let centerWeight = u;
            const dZoom = kfB.zoomLog10 - kfA.zoomLog10;
            if (Math.abs(dZoom) > 0.25) {
                const expA = Math.pow(10, -dZoom);
                const expU = Math.pow(10, -dZoom * u);
                const denom = 1 - expA;
                if (Math.abs(denom) > 1e-12) {
                    centerWeight = clamp((1 - expU) / denom, 0, 1);
                }
            }

            return {
                centerRe: lerpDecimalStrings(kfA.centerRe, kfB.centerRe, centerWeight),
                centerIm: lerpDecimalStrings(kfA.centerIm, kfB.centerIm, centerWeight),
                zoomLog10,
                param: kfA.param + (kfB.param - kfA.param) * u,
                morphAlpha: kfA.morphAlpha + (kfB.morphAlpha - kfA.morphAlpha) * u,
                lightAzimuth: kfA.lightAzimuth + (kfB.lightAzimuth - kfA.lightAzimuth) * u,
                paletteOffset: kfA.paletteOffset + (kfB.paletteOffset - kfA.paletteOffset) * u
            };
        }

        encodeStateToHash(state) {
            if (!state || typeof state !== "object") return "#";
            const params = new URLSearchParams();

            const setStr = (k, v) => {
                if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
            };
            const setNum = (k, v) => {
                if (v !== undefined && v !== null && Number.isFinite(Number(v))) {
                    params.set(k, String(Number(v)));
                }
            };

            setStr("re", toPlainDecimalString(state.centerRe));
            setStr("im", toPlainDecimalString(state.centerIm));
            setNum("z", state.zoomLog10);
            setStr("f", state.formulaId);
            setStr("expr", state.customExpr);
            setStr("mf", state.morphFormulaId);
            setNum("ma", state.morphAlpha);
            setStr("pal", state.paletteId);
            setStr("cm", state.colorMode);
            setStr("wm", state.warpMode);
            setStr("tt", state.trapType);
            setNum("ls", state.lightStrength);
            if (state.isJulia !== undefined) {
                params.set("j", state.isJulia ? "1" : "0");
            }
            if (state.juliaRe !== undefined) setStr("jre", toPlainDecimalString(state.juliaRe));
            if (state.juliaIm !== undefined) setStr("jim", toPlainDecimalString(state.juliaIm));
            setNum("p", state.param);

            return "#" + params.toString();
        }

        decodeStateFromHash(hashStr) {
            const raw = typeof hashStr === "string" ? hashStr : global.location ? global.location.hash : "";
            const cleaned = raw.replace(/^#/, "").trim();
            if (!cleaned) return null;

            try {
                const params = new URLSearchParams(cleaned);
                if (!params.has("re") && !params.has("im") && !params.has("z") && !params.has("f")) {
                    return null;
                }

                const out = {};
                if (params.has("re")) out.centerRe = toPlainDecimalString(params.get("re"));
                if (params.has("im")) out.centerIm = toPlainDecimalString(params.get("im"));
                if (params.has("z")) {
                    const z = Number(params.get("z"));
                    if (Number.isFinite(z)) out.zoomLog10 = z;
                }
                if (params.has("f")) out.formulaId = params.get("f");
                if (params.has("expr")) out.customExpr = params.get("expr");
                if (params.has("mf")) out.morphFormulaId = params.get("mf");
                if (params.has("ma")) {
                    const ma = Number(params.get("ma"));
                    if (Number.isFinite(ma)) out.morphAlpha = ma;
                }
                if (params.has("pal")) out.paletteId = params.get("pal");
                if (params.has("cm")) out.colorMode = params.get("cm");
                if (params.has("wm")) out.warpMode = params.get("wm");
                if (params.has("tt")) out.trapType = params.get("tt");
                if (params.has("ls")) {
                    const ls = Number(params.get("ls"));
                    if (Number.isFinite(ls)) out.lightStrength = ls;
                }
                if (params.has("j")) {
                    const jv = params.get("j");
                    out.isJulia = jv === "1" || jv === "true";
                }
                if (params.has("jre")) out.juliaRe = toPlainDecimalString(params.get("jre"));
                if (params.has("jim")) out.juliaIm = toPlainDecimalString(params.get("jim"));
                if (params.has("p")) {
                    const p = Number(params.get("p"));
                    if (Number.isFinite(p)) out.param = p;
                }
                return out;
            } catch (_e) {
                return null;
            }
        }

        _triggerDownload(url, filename) {
            if (!global.document) return;
            const a = global.document.createElement("a");
            a.href = url;
            a.download = filename;
            a.style.display = "none";
            global.document.body.appendChild(a);
            a.click();
            global.setTimeout(() => {
                if (a.parentNode) a.parentNode.removeChild(a);
                if (url.startsWith("blob:") && global.URL && global.URL.revokeObjectURL) {
                    global.URL.revokeObjectURL(url);
                }
            }, 1000);
        }

        exportSnapshot(renderer, state, width, height, filename) {
            const outName = filename || `fractal-${Date.now()}.png`;
            let targetCanvas = null;

            if (renderer && typeof renderer.renderSnapshot === "function") {
                targetCanvas = renderer.renderSnapshot(width, height, state);
            } else if (renderer && typeof renderer.renderToCanvas === "function") {
                targetCanvas = renderer.renderToCanvas(width, height, state);
            } else {
                const srcCanvas = (renderer && renderer.canvas) || renderer;
                if (srcCanvas && typeof srcCanvas.toDataURL === "function") {
                    const targetW = width || srcCanvas.width || 1920;
                    const targetH = height || srcCanvas.height || 1080;
                    if (
                        global.document &&
                        (targetW !== srcCanvas.width || targetH !== srcCanvas.height)
                    ) {
                        const off = global.document.createElement("canvas");
                        off.width = targetW;
                        off.height = targetH;
                        const octx = off.getContext("2d");
                        octx.drawImage(srcCanvas, 0, 0, targetW, targetH);
                        targetCanvas = off;
                    } else {
                        targetCanvas = srcCanvas;
                    }
                }
            }

            if (!targetCanvas) return false;

            if (typeof targetCanvas.toBlob === "function" && global.URL && global.URL.createObjectURL) {
                targetCanvas.toBlob((blob) => {
                    if (!blob) return;
                    const url = global.URL.createObjectURL(blob);
                    this._triggerDownload(url, outName);
                }, "image/png");
                return true;
            }
            if (typeof targetCanvas.toDataURL === "function") {
                const dataUrl = targetCanvas.toDataURL("image/png");
                this._triggerDownload(dataUrl, outName);
                return true;
            }
            return false;
        }

        startRecording(canvas, onStop) {
            if (this.isRecording()) return false;
            if (
                typeof global.MediaRecorder === "undefined" ||
                !canvas ||
                typeof canvas.captureStream !== "function"
            ) {
                return false;
            }

            const candidates = [
                "video/webm;codecs=vp9",
                "video/webm;codecs=vp8",
                "video/webm"
            ];
            let mimeType = "";
            if (typeof global.MediaRecorder.isTypeSupported === "function") {
                for (let i = 0; i < candidates.length; i++) {
                    if (global.MediaRecorder.isTypeSupported(candidates[i])) {
                        mimeType = candidates[i];
                        break;
                    }
                }
            }

            try {
                const stream = canvas.captureStream(30);
                const recorderOptions = mimeType ? { mimeType } : undefined;
                const recorder = new global.MediaRecorder(stream, recorderOptions);
                this._recordedChunks = [];
                this._onRecordingStop = typeof onStop === "function" ? onStop : null;

                recorder.ondataavailable = (ev) => {
                    if (ev.data && ev.data.size > 0) {
                        this._recordedChunks.push(ev.data);
                    }
                };

                recorder.onstop = () => {
                    const blob = new Blob(this._recordedChunks, {
                        type: mimeType || "video/webm"
                    });
                    const url =
                        global.URL && global.URL.createObjectURL
                            ? global.URL.createObjectURL(blob)
                            : "";
                    if (url) {
                        this._triggerDownload(url, `fractal-cinema-${Date.now()}.webm`);
                    }
                    if (this._onRecordingStop) {
                        this._onRecordingStop(blob, url);
                    }
                    this._recorder = null;
                    this._recordedChunks = [];
                };

                recorder.start(100);
                this._recorder = recorder;
                return true;
            } catch (_e) {
                this._recorder = null;
                return false;
            }
        }

        stopRecording() {
            if (this._recorder && this._recorder.state !== "inactive") {
                this._recorder.stop();
                return true;
            }
            return false;
        }

        isRecording() {
            return Boolean(this._recorder && this._recorder.state === "recording");
        }
    }

    const defaultSequencer = new CinemaSequencer();
    [
        "addKeyframe",
        "removeKeyframe",
        "clear",
        "getKeyframes",
        "setDuration",
        "play",
        "stop",
        "isPlaying",
        "step",
        "encodeStateToHash",
        "decodeStateFromHash",
        "exportSnapshot",
        "startRecording",
        "stopRecording",
        "isRecording"
    ].forEach((methodName) => {
        CinemaSequencer[methodName] = function () {
            return defaultSequencer[methodName].apply(defaultSequencer, arguments);
        };
    });

    FractalApp.Features = {
        LANDMARKS,
        OrbitOverlay,
        ZoomAutopilot,
        NebulabrotEngine,
        CinemaSequencer
    };
})(window);
