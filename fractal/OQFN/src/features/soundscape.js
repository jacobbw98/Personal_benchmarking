/**
 * Feature 4: Fractal Audio Synthesizer / Orbit Sonification
 * Pure Web Audio API synthesizer converting complex orbit trajectories into
 * quantized harmonic plucks over a filtered ambient drone and stereo delay.
 */

const SCALES = {
  pentatonic: [0, 2, 4, 7, 9],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  hirajoshi: [0, 2, 3, 7, 8],
  dorian: [0, 2, 3, 5, 7, 9, 10],
};

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class FractalSoundscape {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.analyser = null;
    this.freqData = null;
    this.droneOscA = null;
    this.droneOscB = null;
    this.droneFilter = null;
    this.droneGain = null;
    this.delayL = null;
    this.delayR = null;
    this.voiceBus = null;

    this.running = false;
    this.volume = 0.45;
    this.scaleName = 'pentatonic';
    this.orbitPoints = [];
    this.stepIndex = 0;
    this.timerId = null;
  }

  /**
   * Lazily initialize the Web Audio graph and start orbit sonification.
   */
  start() {
    if (this.running) return;
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : null;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.0001, now);
    this.masterGain.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, this.volume),
      now + 0.15
    );

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.78;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    this.masterGain.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    // Subtle ambient drone (lowpass-filtered saw + triangle sub-octave)
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.setValueAtTime(210, now);
    this.droneFilter.Q.setValueAtTime(1.8, now);

    this.droneGain = ctx.createGain();
    this.droneGain.gain.setValueAtTime(0.11, now);

    this.droneOscA = ctx.createOscillator();
    this.droneOscA.type = 'sawtooth';
    this.droneOscA.frequency.setValueAtTime(midiToFreq(36), now); // C2

    this.droneOscB = ctx.createOscillator();
    this.droneOscB.type = 'triangle';
    this.droneOscB.frequency.setValueAtTime(midiToFreq(43), now); // G2

    this.droneOscA.connect(this.droneFilter);
    this.droneOscB.connect(this.droneFilter);
    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.masterGain);

    this.droneOscA.start(now);
    this.droneOscB.start(now);

    // Voice bus with stereo ping-pong-like dual delay
    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.setValueAtTime(0.85, now);
    this.voiceBus.connect(this.masterGain);

    this.delayL = ctx.createDelay(1.0);
    this.delayL.delayTime.setValueAtTime(0.24, now);
    this.delayR = ctx.createDelay(1.0);
    this.delayR.delayTime.setValueAtTime(0.36, now);

    const fbL = ctx.createGain();
    fbL.gain.setValueAtTime(0.32, now);
    const fbR = ctx.createGain();
    fbR.gain.setValueAtTime(0.28, now);

    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(0.28, now);

    this.voiceBus.connect(this.delayL);
    this.voiceBus.connect(this.delayR);
    this.delayL.connect(fbL);
    fbL.connect(this.delayR);
    this.delayR.connect(fbR);
    fbR.connect(this.delayL);

    if (typeof ctx.createStereoPanner === 'function') {
      const panL = ctx.createStereoPanner();
      panL.pan.setValueAtTime(-0.65, now);
      const panR = ctx.createStereoPanner();
      panR.pan.setValueAtTime(0.65, now);
      this.delayL.connect(panL);
      this.delayR.connect(panR);
      panL.connect(wetGain);
      panR.connect(wetGain);
    } else {
      this.delayL.connect(wetGain);
      this.delayR.connect(wetGain);
    }
    wetGain.connect(this.masterGain);

    this.running = true;
    this.stepIndex = 0;
    this.timerId = setInterval(() => this._tickOrbit(), 140);
  }

  /**
   * Stop sonification, silence oscillators, and disconnect audio nodes cleanly.
   */
  stop() {
    this.running = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }

    const ctx = this.ctx;
    if (ctx && this.masterGain) {
      const now = ctx.currentTime;
      try {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(
          Math.max(0.0001, this.masterGain.gain.value),
          now
        );
        this.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      } catch {
        // Ignore teardown timing errors
      }
    }

    const nodes = [
      this.droneOscA,
      this.droneOscB,
      this.droneFilter,
      this.droneGain,
      this.delayL,
      this.delayR,
      this.voiceBus,
      this.masterGain,
      this.analyser,
    ];

    for (const osc of [this.droneOscA, this.droneOscB]) {
      if (osc) {
        try {
          osc.stop((ctx ? ctx.currentTime : 0) + 0.06);
        } catch {
          // Ignore if already stopped
        }
      }
    }

    setTimeout(() => {
      if (this.running) return;
      for (const node of nodes) {
        if (node && typeof node.disconnect === 'function') {
          try {
            node.disconnect();
          } catch {
            // Ignore already disconnected
          }
        }
      }
    }, 80);

    this.droneOscA = null;
    this.droneOscB = null;
    this.droneFilter = null;
    this.droneGain = null;
    this.delayL = null;
    this.delayR = null;
    this.voiceBus = null;
    this.masterGain = null;
    this.analyser = null;
    this.freqData = null;
  }

  /**
   * Set master output volume (0..1).
   * @param {number} v
   */
  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (this.ctx && this.masterGain && this.running) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(Math.max(0.0001, this.volume), now, 0.04);
    }
  }

  /**
   * Select musical scale by name.
   * @param {'pentatonic'|'lydian'|'hirajoshi'|'dorian'} name
   */
  setScale(name) {
    if (SCALES[name]) {
      this.scaleName = name;
    }
  }

  /**
   * Update the active orbit points [ [x, y], ... ] used for melodic stepping.
   * @param {Array<[number, number]>} points
   */
  setOrbit(points) {
    this.orbitPoints = Array.isArray(points) ? points : [];
    if (this.stepIndex >= this.orbitPoints.length) {
      this.stepIndex = 0;
    }
  }

  /**
   * Return normalized spectral energy in [0, 1] for HUD reactivity.
   * @returns {number}
   */
  getAudioEnergy() {
    if (!this.running || !this.analyser || !this.freqData) return 0;
    this.analyser.getByteFrequencyData(this.freqData);
    let sum = 0;
    for (let i = 0; i < this.freqData.length; i++) {
      sum += this.freqData[i];
    }
    return Math.min(1, sum / (this.freqData.length * 160));
  }

  _tickOrbit() {
    if (!this.running || !this.ctx || !this.voiceBus) return;
    if (!this.orbitPoints || this.orbitPoints.length === 0) return;

    const pt = this.orbitPoints[this.stepIndex % this.orbitPoints.length];
    this.stepIndex = (this.stepIndex + 1) % this.orbitPoints.length;

    const x = Number(pt?.[0]) || 0;
    const y = Number(pt?.[1]) || 0;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    const mag = Math.min(4.0, Math.hypot(x, y));
    const angle = Math.atan2(y, x); // [-PI, PI]
    const normAng = (angle + Math.PI) / (2 * Math.PI); // [0, 1]

    const scale = SCALES[this.scaleName] || SCALES.pentatonic;
    const totalNotes = scale.length * 3; // 3 octaves across MIDI 48..84
    const degreeIdx = Math.min(totalNotes - 1, Math.floor(normAng * totalNotes));
    const octave = Math.floor(degreeIdx / scale.length);
    const interval = scale[degreeIdx % scale.length];
    const midi = Math.max(48, Math.min(84, 48 + octave * 12 + interval));
    const freq = midiToFreq(midi);

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = mag > 1.3 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoff = 420 + Math.min(1, mag / 2.5) * 3200;
    filter.frequency.setValueAtTime(cutoff, now);
    filter.Q.setValueAtTime(2.2, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.18, now + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    osc.connect(filter);
    filter.connect(env);

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      const pan = Math.max(-0.9, Math.min(0.9, (x / (mag + 0.4)) * 0.85));
      panner.pan.setValueAtTime(pan, now);
      env.connect(panner);
      panner.connect(this.voiceBus);
    } else {
      env.connect(this.voiceBus);
    }

    // Gently breathe drone filter with orbit radius
    if (this.droneFilter) {
      this.droneFilter.frequency.setTargetAtTime(160 + mag * 90, now, 0.08);
    }

    osc.start(now);
    osc.stop(now + 0.36);
  }
}
