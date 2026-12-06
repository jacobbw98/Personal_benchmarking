(function (global) {
    "use strict";

    const FractalApp = (global.FractalApp = global.FractalApp || {});

    const semitonesToRatios = (semitones) =>
        semitones.map((s) => Math.pow(2, s / 12));

    const SCALES = {
        pentatonic: {
            id: "pentatonic",
            name: "Pentatonic",
            ratios: semitonesToRatios([0, 2, 4, 7, 9])
        },
        lydian: {
            id: "lydian",
            name: "Lydian",
            ratios: semitonesToRatios([0, 2, 4, 6, 7, 9, 11])
        },
        minor: {
            id: "minor",
            name: "Natural Minor",
            ratios: semitonesToRatios([0, 2, 3, 5, 7, 8, 10])
        },
        hirajoshi: {
            id: "hirajoshi",
            name: "Hirajoshi",
            ratios: semitonesToRatios([0, 2, 3, 7, 8])
        },
        just: {
            id: "just",
            name: "Just Intonation",
            ratios: [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 15 / 8]
        }
    };

    const BASE_FREQ = 130.81278265; // C3
    const MAX_VOICES = 8;
    const LOOKAHEAD_SEC = 0.12;
    const SCHEDULER_INTERVAL_MS = 25;

    function clamp(val, min, max) {
        if (!Number.isFinite(val)) return min;
        return val < min ? min : val > max ? max : val;
    }

    class OrbitSynthEngine {
        constructor() {
            this._ctx = null;
            this._masterGain = null;
            this._analyser = null;
            this._compressor = null;
            this._padGain = null;
            this._padOscA = null;
            this._padOscB = null;
            this._padFilter = null;

            this._enabled = false;
            this._scaleId = "pentatonic";
            this._volume = 0.6;
            this._tempo = 110;

            this._sequence = [];
            this._period = 0;
            this._escaped = false;
            this._lyapunov = 0;
            this._stepIndex = 0;
            this._nextNoteTime = 0;
            this._schedulerTimer = null;
            this._activeVoices = new Set();
        }

        _ensureContext() {
            if (this._ctx) return true;
            const AudioCtx = global.AudioContext || global.webkitAudioContext;
            if (!AudioCtx) return false;
            try {
                const ctx = new AudioCtx();
                const compressor = ctx.createDynamicsCompressor();
                compressor.threshold.value = -16;
                compressor.knee.value = 18;
                compressor.ratio.value = 4;
                compressor.attack.value = 0.005;
                compressor.release.value = 0.15;

                const masterGain = ctx.createGain();
                masterGain.gain.value = 0.0001;

                const analyser = ctx.createAnalyser();
                analyser.fftSize = 1024;
                analyser.smoothingTimeConstant = 0.78;

                compressor.connect(masterGain);
                masterGain.connect(analyser);
                analyser.connect(ctx.destination);

                // Subtle harmonic pad for interior (non-escaping) orbits
                const padFilter = ctx.createBiquadFilter();
                padFilter.type = "lowpass";
                padFilter.frequency.value = 600;
                padFilter.Q.value = 1.2;

                const padGain = ctx.createGain();
                padGain.gain.value = 0.0001;

                const padOscA = ctx.createOscillator();
                padOscA.type = "triangle";
                padOscA.frequency.value = BASE_FREQ;

                const padOscB = ctx.createOscillator();
                padOscB.type = "sine";
                padOscB.frequency.value = BASE_FREQ * 1.5;

                padOscA.connect(padFilter);
                padOscB.connect(padFilter);
                padFilter.connect(padGain);
                padGain.connect(compressor);

                padOscA.start();
                padOscB.start();

                this._ctx = ctx;
                this._compressor = compressor;
                this._masterGain = masterGain;
                this._analyser = analyser;
                this._padFilter = padFilter;
                this._padGain = padGain;
                this._padOscA = padOscA;
                this._padOscB = padOscB;
                return true;
            } catch (_err) {
                return false;
            }
        }

        enable() {
            if (!this._ensureContext()) {
                this._enabled = false;
                return false;
            }
            if (this._ctx.state === "suspended" && typeof this._ctx.resume === "function") {
                this._ctx.resume().catch(() => {});
            }
            this._enabled = true;
            const now = this._ctx.currentTime;
            this._masterGain.gain.cancelScheduledValues(now);
            this._masterGain.gain.setTargetAtTime(this._volume * 0.45, now, 0.04);
            this._nextNoteTime = now + 0.03;

            if (!this._schedulerTimer) {
                this._schedulerTimer = global.setInterval(
                    () => this._schedulerTick(),
                    SCHEDULER_INTERVAL_MS
                );
            }
            return true;
        }

        disable() {
            this._enabled = false;
            if (this._schedulerTimer) {
                global.clearInterval(this._schedulerTimer);
                this._schedulerTimer = null;
            }
            if (this._ctx && this._masterGain) {
                const now = this._ctx.currentTime;
                this._masterGain.gain.cancelScheduledValues(now);
                this._masterGain.gain.setTargetAtTime(0.0001, now, 0.03);
                if (this._padGain) {
                    this._padGain.gain.cancelScheduledValues(now);
                    this._padGain.gain.setTargetAtTime(0.0001, now, 0.03);
                }
            }
            return false;
        }

        isEnabled() {
            return this._enabled;
        }

        getScaleList() {
            return Object.keys(SCALES).map((key) => ({
                id: SCALES[key].id,
                name: SCALES[key].name
            }));
        }

        setScale(scaleId) {
            if (Object.prototype.hasOwnProperty.call(SCALES, scaleId)) {
                this._scaleId = scaleId;
            }
        }

        setVolume(vol) {
            this._volume = clamp(Number(vol), 0, 1);
            if (this._ctx && this._masterGain && this._enabled) {
                const now = this._ctx.currentTime;
                this._masterGain.gain.setTargetAtTime(this._volume * 0.45, now, 0.03);
            }
        }

        setTempo(bpm) {
            this._tempo = clamp(Number(bpm) || 110, 30, 240);
        }

        _mapPointToNote(zr, zi) {
            const scale = SCALES[this._scaleId] || SCALES.pentatonic;
            const ratios = scale.ratios;
            const radius = Math.hypot(zr, zi);
            const angle = Math.atan2(zi, zr);

            // Map log-scaled radius into 2.5 octaves of the selected scale
            const normRadius = clamp(Math.log1p(radius) / 2.6, 0, 1);
            const totalSteps = ratios.length * 2 + 2;
            const stepFloat = normRadius * totalSteps;
            const degreeIdx = Math.floor(stepFloat);
            const octave = Math.floor(degreeIdx / ratios.length);
            const degree = degreeIdx % ratios.length;
            const freq = clamp(
                BASE_FREQ * Math.pow(2, octave) * ratios[degree],
                65,
                2400
            );

            // Angle maps cleanly to stereo pan [-0.85, 0.85] and lowpass cutoff
            const pan = clamp(Math.cos(angle) * 0.85, -0.85, 0.85);
            const cutoffNorm = 0.5 + 0.5 * Math.sin(angle);
            const cutoff = this._escaped
                ? 900 + cutoffNorm * 4200
                : 350 + cutoffNorm * 2200;

            return { freq, pan, cutoff };
        }

        updateOrbit(points, period, escaped, lyapunov) {
            if (!Array.isArray(points) || points.length === 0) {
                this._sequence = [];
                this._period = 0;
                this._escaped = false;
                this._lyapunov = 0;
                this._stepIndex = 0;
                return;
            }

            const safePeriod = Number.isFinite(period) && period > 0 ? Math.min(Math.floor(period), 16) : 0;
            this._period = safePeriod;
            this._escaped = Boolean(escaped);
            this._lyapunov = Number.isFinite(lyapunov) ? clamp(lyapunov, -4, 4) : 0;

            let sourcePoints;
            if (safePeriod > 0 && !this._escaped && points.length >= safePeriod) {
                sourcePoints = points.slice(points.length - safePeriod);
            } else {
                const limit = Math.min(points.length, 32);
                sourcePoints = points.slice(0, limit);
            }

            const mapped = [];
            for (let i = 0; i < sourcePoints.length; i++) {
                const pt = sourcePoints[i];
                if (!pt || pt.length < 2) continue;
                const zr = Number(pt[0]);
                const zi = Number(pt[1]);
                if (!Number.isFinite(zr) || !Number.isFinite(zi)) continue;
                mapped.push(this._mapPointToNote(zr, zi));
            }

            this._sequence = mapped;
            if (this._sequence.length > 0) {
                this._stepIndex = this._stepIndex % this._sequence.length;
            } else {
                this._stepIndex = 0;
            }

            // Update harmonic pad state
            if (this._ctx && this._padGain && this._padOscA && this._padOscB && this._enabled) {
                const now = this._ctx.currentTime;
                if (this._sequence.length > 0 && !this._escaped) {
                    const rootFreq = clamp(this._sequence[0].freq * 0.5, 65, 440);
                    this._padOscA.frequency.setTargetAtTime(rootFreq, now, 0.08);
                    this._padOscB.frequency.setTargetAtTime(rootFreq * 1.5, now, 0.08);
                    this._padFilter.frequency.setTargetAtTime(
                        clamp(420 + (this._lyapunov + 2) * 120, 220, 1400),
                        now,
                        0.08
                    );
                    this._padGain.gain.setTargetAtTime(0.09, now, 0.12);
                } else {
                    this._padGain.gain.setTargetAtTime(0.0001, now, 0.08);
                }
            }
        }

        _schedulerTick() {
            if (!this._enabled || !this._ctx || this._sequence.length === 0) return;

            const now = this._ctx.currentTime;
            if (this._nextNoteTime < now - 0.1) {
                this._nextNoteTime = now + 0.02;
            }

            // Subdivision: periodic motifs play steady rhythmic pulses; chaotic orbits ripple faster
            const beatSec = 60 / this._tempo;
            const stepSec = this._period > 0 ? beatSec * 0.5 : beatSec * 0.375;

            while (this._nextNoteTime < now + LOOKAHEAD_SEC) {
                const note = this._sequence[this._stepIndex % this._sequence.length];
                this._triggerVoice(note, this._nextNoteTime, stepSec);
                this._stepIndex = (this._stepIndex + 1) % this._sequence.length;
                this._nextNoteTime += stepSec;
            }
        }

        _triggerVoice(note, startTime, stepSec) {
            if (!this._ctx || !this._compressor) return;

            // Cap polyphony cleanly by releasing oldest active voice if full
            if (this._activeVoices.size >= MAX_VOICES) {
                const oldest = this._activeVoices.values().next().value;
                if (oldest) {
                    try {
                        oldest.gain.gain.cancelScheduledValues(startTime);
                        oldest.gain.gain.setTargetAtTime(0.0001, startTime, 0.01);
                        oldest.osc.stop(startTime + 0.04);
                        if (oldest.shimmerOsc) oldest.shimmerOsc.stop(startTime + 0.04);
                    } catch (_e) {}
                    this._activeVoices.delete(oldest);
                }
            }

            const ctx = this._ctx;
            const osc = ctx.createOscillator();
            const filter = ctx.createBiquadFilter();
            const gain = ctx.createGain();
            const panner = typeof ctx.createStereoPanner === "function"
                ? ctx.createStereoPanner()
                : null;

            const isEscaped = this._escaped;
            osc.type = isEscaped ? "sine" : "triangle";
            osc.frequency.setValueAtTime(note.freq, startTime);

            filter.type = "lowpass";
            filter.frequency.setValueAtTime(note.cutoff, startTime);
            filter.Q.setValueAtTime(isEscaped ? 2.5 : 1.0 + clamp(this._lyapunov + 1, 0, 2.5), startTime);

            const attack = isEscaped ? 0.012 : 0.025;
            const duration = isEscaped
                ? clamp(stepSec * 1.35, 0.14, 0.75)
                : clamp(stepSec * 1.65, 0.22, 1.1);
            const peakGain = isEscaped ? 0.14 : 0.16;

            gain.gain.setValueAtTime(0.0001, startTime);
            gain.gain.exponentialRampToValueAtTime(peakGain, startTime + attack);
            gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

            osc.connect(filter);

            let shimmerOsc = null;
            if (isEscaped) {
                // Airy octave + fifth shimmer overtone
                shimmerOsc = ctx.createOscillator();
                const shimmerGain = ctx.createGain();
                shimmerOsc.type = "triangle";
                shimmerOsc.frequency.setValueAtTime(clamp(note.freq * 2.006, 80, 4800), startTime);
                shimmerGain.gain.setValueAtTime(0.28, startTime);
                shimmerOsc.connect(shimmerGain);
                shimmerGain.connect(filter);
                shimmerOsc.start(startTime);
                shimmerOsc.stop(startTime + duration + 0.02);
            }

            if (panner) {
                panner.pan.setValueAtTime(note.pan, startTime);
                filter.connect(panner);
                panner.connect(gain);
            } else {
                filter.connect(gain);
            }
            gain.connect(this._compressor);

            const voiceRecord = { osc, shimmerOsc, gain };
            this._activeVoices.add(voiceRecord);

            osc.onended = () => {
                this._activeVoices.delete(voiceRecord);
                try {
                    osc.disconnect();
                    if (shimmerOsc) shimmerOsc.disconnect();
                    filter.disconnect();
                    if (panner) panner.disconnect();
                    gain.disconnect();
                } catch (_e) {}
            };

            osc.start(startTime);
            osc.stop(startTime + duration + 0.02);
        }

        getWaveformData(uint8Array) {
            if (!uint8Array || typeof uint8Array.length !== "number") {
                return uint8Array;
            }
            if (this._enabled && this._analyser) {
                this._analyser.getByteTimeDomainData(uint8Array);
            } else {
                uint8Array.fill(128);
            }
            return uint8Array;
        }
    }

    FractalApp.OrbitSynth = new OrbitSynthEngine();
})(window);
