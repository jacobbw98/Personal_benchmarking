# ABYSSAL — Infinite Zoom Fractal Studio (`OQFN`)

Zero-dependency **WebGL2 + Arbitrary-Precision Perturbation** fractal explorer capable of deep zooming past `10^40×+` with live function switching, custom complex expression compilation, and 12 interactive creative/scientific tools.

## Quick Start

Serve the directory over HTTP (required for ES modules and Web Workers):

```bash
cd fractal/OQFN
python3 -m http.server 8765
```

- **App**: http://127.0.0.1:8765/
- **Unit & WebGL2 Shader Tests**: http://127.0.0.1:8765/tests/unit-tests.html

## Core Architecture

- **Arbitrary-Precision Perturbation (`src/math/bigfixed.js`, `src/math/perturbation.js`, `src/workers/orbit-worker.js`)**: `BigInt` fixed-point coordinates scaling bit depth dynamically (`requiredBits`), extended float-exponent (`FE`) GPU deltas, Zhuoran automatic rebasing, and GPU-guided self-healing anchor selection across 8 built-in formulas (`Mandelbrot`, `Burning Ship`, `Tricorn`, `Cubic`, `Quartic`, `Celtic`, `Perp. Burning Ship`, `Phoenix`).
- **Custom Expression Compiler (`src/math/expr-compiler.js`)**: Safe recursive-descent parser compiling complex formulas (supporting `z`, `c`, `i`, `p`, `sin`, `cos`, `tan`, `sinh`, `cosh`, `tanh`, `exp`, `log`, `sqrt`, `abs`, `mag`, `arg`, `conj`, `re`, `im`, `inv`, and convergent Newton/Nova fractals) to GLSL ES 3.00 and JS.
- **Two-Pass WebGL2 Pipeline (`src/renderer/shaders.js`, `src/renderer/webgl-engine.js`)**: Pass 1 writes continuous smooth iteration, trap, and phase fields to `RGBA32F` FBOs; Pass 2 applies palette LUTs, histogram equalization, 3D Sobel lighting, Nebulabrot compositing, and Split-View comparison.

## 12 Novel Features

1. **Formula Morph Lab & Split-View Comparator** — Smooth homotopy blending between formulas plus a draggable `A | B` split-screen comparison.
2. **Live Dual-Space Julia Portal** (`src/renderer/julia-portal.js`) — Real-time Julia preview under the cursor with Seed Lock and instant Teleport.
3. **Orbital Trajectory & Phase-Space Web** (`src/features/orbit-web.js`) — Live/pinned orbit paths, periodic cycle detection, Lyapunov exponent estimation, and a Phase-Space Radar inset at deep zoom.
4. **Fractal Audio Synthesizer** (`src/features/soundscape.js`) — Web Audio API scale-quantized orbit arpeggiator, filtered drone, and stereo delay.
5. **3D Relief Lighting** — 3×3 Sobel normal map and interactive Blinn-Phong lighting (`Shift + Drag` to move the light source).
6. **Geometric Orbit Traps** — Crosshair, Ring, Pickover Stalks, Golden Spiral, Star Polygon, and Grid Lattice.
7. **Autopilot "Beauty-Seeker" Infinite Zoom** (`src/features/beauty-seeker.js`) — Scores a downsampled GPU field for boundary transitions and gradient richness to steer infinite dives automatically.
8. **Optics & Coordinate Lenses** — Log-Polar Unwrap, N-fold Kaleidoscope, Möbius Warp, and Droste Conformal Spiral.
9. **Progressive Nebulabrot Mode** (`src/workers/nebula-worker.js`) — Multi-band Monte-Carlo Buddhabrot/Nebulabrot density worker with log-compressed HDR tone mapping.
10. **Wonders Atlas, Keyframes & 4K/WebM Studio** (`src/features/cinema.js`) — 10 landmarks (including `10^24×` and `10^41×` coordinates), `localStorage` bookmarks, shareable `#abyssal=...` URL hashes, keyframe flythroughs, `3840×2160` PNG export, and 30 FPS WebM capture.
11. **Math Telemetry, Fractal Dimension & Histogram EQ** (`src/features/telemetry.js`) — Live escape-time sparkline, box-counting boundary dimension `D`, and CDF contrast equalization.
12. **Chroma Alchemy & Multi-Stop Gradient Editor** (`src/features/palettes.js`) — 10 palettes, stop editor, harmony generator, audio-reactive phase drift, and deterministic k-means++ palette extraction from uploaded images.
