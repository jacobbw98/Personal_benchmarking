# 4D Shape Benchmarks

Local-model coding benchmarks: each model was served locally, then asked (via the `omp` agent harness) to write a C++ demo app showing how higher-dimensional objects pass through 3D space — 5 traditional shapes, 10 higher-dimensional shapes, a slider to move an object through the extra dimension, and 10 novel features.

## Benchmarks

- [`hyperdim-2026-12-10/`](./hyperdim-2026-12-10/) — "Hyperdimensional C++" benchmark across 9 local models (Strata Studio-served GGUF variants, vLLM bf16, looped Qwen 3.8, Majorana-1 GPU/CPU). Includes per-model generated sources, build methods, run logs, driver scripts, `results.json`, and `report.md`.

## Hyperdimensional C++ results (2026-12-10, retry pass)

| Model | Serve | Load (s) | omp rc | Run (s) | Build | Method | C++ LoC | Attempts |
|---|---|---|---|---|---|---|---|---|
| qwen4-35b-gsq-rco-iq3-xxs | ok | 11.6 | 0 | 970.6 | ✅ | g++ sdl2 | 338 | 1 |
| qwen4-35b-gsq-rco-iq3-s | ok | 13.2 | 1 | 652.2 | ✅ | cmake | 817 | 1 |
| qwen4-35b-strata-ultra | ok | 51.6 | 0 | 5793.5 | ✅ | g++ sdl2 | 968 | 2 |
| qwen4-35b-bf16 | ok | 103.9 | 0 | 8199.7 | ✅ | g++ sdl2 | 612 | 2 |
| looped-qwen38 | ok | 66.9 | 0 | 1540.9 | ✅ | g++ sdl2 | 485 | 1 |
| qwen4-35b-gsq-rco-iq3-s-cpu | ok | 32.9 | 1 | 6703.6 | ❌ | - | 0 | 2 |
| qwen4-35b-vllm-bf16 | ok | 183.5 | 0 | 1375.9 | ✅ | cmake | 12521 | 2 |
| majorana-1-gpu | ok | 108.9 | 0 | 47899.9 | ✅ | g++ sdl2 | 720 | 1 |
| majorana-1-cpu | ok | 27.3 | 1 | 52253.1 | ✅ | g++ sdl2 | 818 | 2 |

Notes:
- `Attempts: 2` = model failed the first pass (no C++ produced or build failure); it was rerun with the failure fed back to `omp`, which fixed it.
- Compiled binaries, build trees, vendored deps (`deps/raylib`), and `.deb` downloads are excluded; only generated sources, build files, logs, and results are kept.
- `driver.py` / `driver_retry.py` reproduce the benchmark flow: serve model via Strata Studio → run `omp` with the prompt → measure load/run time → attempt build → record LoC.
