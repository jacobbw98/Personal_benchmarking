# hyperdim — higher-dimensional objects passing through 3-D space

A zero-dependency C++17 terminal demo. Fifteen objects — five traditional 3-D
shapes and ten 4-D/5-D polytopes — are rotated in their native dimension,
projected into 3-D, and cut by a **hyperplane you sweep with the slider**.
The cross-section is rendered live, so you watch a higher-dimensional object
be *born*, *morph*, and *vanish* inside your 3-D slice — exactly the way a
3-D object passing through a 2-D world would appear to its inhabitants as a
changing outline.

No libraries, no windowing system: the renderer draws into a truecolor
ANSI character grid, so it runs in any terminal (SSH included).

## Build & run

```sh
make                 # g++ -std=c++17 -O2 -Wall -Wextra
./hyperdim           # interactive demo
./hyperdim --selftest    # geometry sanity checks (non-interactive)
./hyperdim --snap OUT.ans [shapeIdx] [t]   # headless single frame
```

## The slider (the core control)

`Left`/`Right` arrows move the slider: the coordinate along the **extra
dimension** (W in 4-D shapes, W or V in 5-D shapes — press `a` to switch
axis). In *slice* and *both* views the slider positions the cutting
hyperplane; in *projection* view it flies the whole object through the extra
dimension with perspective foreshortening.

## Shapes (15)

Traditional 3-D: **Cube**, **Sphere**, **Tetrahedron**, **Octahedron**, **Torus**.

Higher-dimensional:

| # | Shape | Dim | What its slice shows |
|---|-------------|-----|----------------------------------------------|
| 6 | Tesseract (4-cube) | 4 | cube that appears, morphs, shrinks away |
| 7 | Glome (3-sphere) | 4 | sphere growing from a point to max and back |
| 8 | 5-cell (pentachoron) | 4 | tetrahedra morphing through sizes |
| 9 | 16-cell (orthoplex) | 4 | octahedron-like sections |
| 10 | 24-cell | 4 | octahedra/cube sections, self-dual |
| 11 | 4-torus (duotorus) | 4 | two disjoint circles (non-convex!) |
| 12 | Penteract (5-cube) | 5 | 4-D cells sweeping through 3-D |
| 13 | 5-simplex (hexateron) | 5 | pentachora sections |
| 14 | 5-demicube | 5 | alternate-vertex penteract sections |
| 15 | 5-orthoplex (10-cell) | 5 | penteract-dual sections |

Select with `1`–`9`, `0` (tenth), or cycle all fifteen with `n`/`p`.

## Keys

| Key | Action |
|--------------|--------------------------------------------------|
| `←` / `→` | **slider** — move through the extra dimension |
| `↑` / `↓` | pitch the 3-D view |
| `,` / `.` | yaw the 3-D view |
| `1`–`9`,`0` | select shape (1st–10th) |
| `n` / `p` | next / previous shape (all 15) |
| `v` | view: projection → slice → **both** |
| `o` | perspective ↔ orthographic |
| `f` | toggle slice fill |
| `r` | toggle 4-D/5-D auto-spin |
| `[` / `]` | spin speed down / up |
| `space` | pause animation |
| `c` | cinematic autopilot (auto-sweeps the slider) |
| `a` | 5-D only: switch slider axis W ↔ V |
| `+` / `-` | zoom |
| `x` | export current frame + slice geometry |
| `h` | help overlay |
| `q` / `Ctrl-C` | quit |

## 10 novel features

1. **Live hyperplane cross-section** — real edge/plane intersection math +
   convex-hull fill: the actual 3-D cut of the N-D object, not a fake morph.
2. **Dual "ghost + slice" view** — the whole N-D wireframe rendered dim while
   the bright cross-section cuts through it, so you see *where* the slice is.
3. **W/V axis switcher** — 5-D objects have two extra dimensions; `a` moves
   the slider through either one.
4. **Auto N-D spin** — Givens rotations in planes like (x,w), (y,w), (v,w)
   with independent rates; speed adjustable with `[`/`]`.
5. **Depth-cued truecolor shading** — per-edge 24-bit color ramp (deep blue →
   cyan → white → amber → red) keyed to view-space depth.
6. **Live telemetry HUD** — vertex/edge counts, dimension, axis, slice
   coordinate, FPS, all updating per frame.
7. **Section metrology** — shoelace area + perimeter of the cross-section
   polygon, recomputed live as you sweep (watch the glome's area peak at the
   equator: `area = π·(R²−t²)` in screen units).
8. **Cinematic autopilot** — `c` sweeps the slider back and forth through the
   extra dimension while yawing the view: a hands-free exhibit loop.
9. **Frame + geometry export** — `x` writes the current truecolor ANSI frame
   (`.ans`, viewable with `less -R`) *and* a dump of every slice intersection
   point in N-D coordinates (`.txt`) for plotting elsewhere.
10. **Help overlay + shape metadata cards** — `h` shows the full cheat sheet;
    every shape carries a one-line construction note in the HUD.

## How it works

- `src/nd.h` — 5-component vectors, Givens rotations, 3×3 view matrices.
- `src/shape.{h,cpp}` — the catalog. Polytopes are stored as vertex sets;
  edges are derived as "all pairs at minimum pairwise distance" (exact for the
  uniform polytopes used). Curved shapes (sphere, tori, glome) are parametric
  meshes. The 5-cell/5-simplex coordinates are Gram–Schmidt-verified regular
  simplices (all pairwise distances equal to 1e-15).
- `src/slice.{h,cpp}` — intersect every edge with the hyperplane
  `coord[axis] = t`; for convex shapes the 2-D convex hull (monotone chain) of
  the projected intersection points *is* the cross-section, so it can be
  filled and measured. Non-convex shapes (tori) show their intersection
  points instead — the 4-torus slice is two separate circles.
- `src/render.{h,cpp}` — character framebuffer, aspect-corrected Bresenham
  lines, scanline polygon fill, run-length-optimized truecolor ANSI output.
- `src/main.cpp` — raw-mode terminal, input, 30 fps loop, HUD, projection
  pipeline (N-D → perspective/ortho → 3-D view spin → screen).

## Verification

`make selftest` checks all 15 shapes (vertex/edge counts vs. known values:
cube 12, tesseract 32, 24-cell 96, penteract 80, 5-demicube 80, …) and that
the tesseract sliced at `w=0` yields the exact expected section (square,
area 4.00 for the `[-1,1]` cube convention).