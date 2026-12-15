# hyperdim — 4D objects passing through 3D space

Terminal demo (pure C++17, zero dependencies): each frame the app intersects a
4D object with the moving hyperplane `w = slider` and raymarches the resulting
3D cross-section. Watch shapes appear, morph, and vanish as they sweep through
our 3D space.

```
make && ./hyperdim
```

## Shapes

**5 traditional (3D, invariant along w — the baseline):**
sphere, cube, torus, cylinder, cone

**10 higher-dimensional (4D):**
glome (3-sphere), tesseract, 5-cell, 16-cell, 24-cell, duocylinder,
spherinder, torinder, ditorus, duotorus (Clifford)

## Slider

Bottom bar: `w [------->----] w=+0.42`. Move with **Left/Right arrows**,
**mouse wheel**, or **click/drag on the slider row**. **Space** toggles
auto-sweep (ping-pong); **+/-** set speed.

## 10 novel features

1. **Auto-sweep ping-pong animation** with adjustable speed (Space, +/-)
2. **4D hyper-rotation** in the x-w and y-w planes (Q/A, W/S): tumble the
   object *in 4D* before slicing — the cross-section changes non-intuitively
3. **Split dual-slice view**: two hyperplanes (`w` and `w+0.6`) side by side (B)
4. **Live cross-section volume meter**: voxel-counted 3D "mass" of the slice (# bar)
5. **Ghost contour**: `+` / `-` glyphs on the surface mark where the *next*
   w-slice is growing or shrinking (G)
6. **Mouse control**: drag the scene to orbit, scrub w by clicking the slider row
7. **Four color modes** (N): normals / W-heat (object-space w hue at the hit) /
   depth / x-ray additive glowing shell (see the hollow interior)
8. **Shape morph**: M holds shape A, `[` `]` blend into the selected shape B
9. **Perspective <-> orthographic camera** toggle (O)
10. **One-key PPM frame export** (F -> `slice.ppm`) with exact w readout

## Controls

| Key | Action |
|---|---|
| Left/Right, wheel, slider click | move w |
| Space | auto-sweep on/off |
| +/- | sweep speed |
| 1-9, 0, z, x, c, v, b | select shape (15 total) |
| [ / ] | cycle shape (or blend when morph held) |
| Q/A, W/S | 4D rotation x-w, y-w |
| mouse drag | orbit view |
| N / B / G / O | color mode / split / ghost / perspective |
| M | hold shape A for morph |
| F | save current slice as PPM |
| ? | help overlay |
| ESC | quit |

## How it works

Signed-distance functions in 4D (`main.cpp`, `sd*` functions). A point on the
screen ray is mapped world -> preslice (inverse 3D orbit) -> object space
(inverse x-w/y-w rotation at fixed `w`), and the 4D SDF gives the march step.
Polytope SDFs use max-of-facet-halfspaces (conservative, exact inside):
16-cell is an L1 ball, 24-cell = tesseract ∩ 16-cell(2), 5-cell from its 5
facet planes (inradius = circumradius/4).

`./hyperdim --selftest` runs headless checks (slice volume vs w, 3D
invariance, PPM validity).
