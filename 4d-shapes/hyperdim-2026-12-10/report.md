# Hyperdimensional C++ Benchmark — 2026-12-10 (retry pass)

Prompt: `Create a demo app in c++ that shows how higher dimensinal objects pass through 3 dimentional space. include 5 traditional shapes, and 10 higher dimensional shapes. Inlcude a slider to move the object thorugh the extra dimention. and incldue 10 novel features`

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
