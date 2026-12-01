# Supplementary material — Doppler speed estimation

Anzor Datunashvili · Numerical Programming, Project 1 · KIU, Fall 2026

This document is referenced from the main report (Section 6). It holds the full numerical tables
and parameters that did not fit within the 8-page report. Every number here is produced by
`python code/python/run_all.py` and is also stored in `results/*.csv`, `results/results.json` and
`results/run_log.txt`.

## S1. Default estimator parameters (`code/python/doppler/estimator.py`)

| Parameter | Value | Meaning |
|---|---|---|
| `n_fft` | auto (≈0.2 s; 4096 at 16 kHz) | FFT length |
| `hop` | `n_fft / 8` | frame step |
| `f_min`, `f_max` | 60 Hz, 2000 Hz | search band for the dominant tone |
| `interp` | log-parabolic | peak interpolation (`none` / `parabolic` / `log-parabolic`) |
| `gate_db` | 25 dB | drop frames this far below the loudest |
| `median` | 5 frames | running-median width |
| `diff_step` | 2 frames | half-stencil h of the central difference |
| `gate_slope` | 0.25 | transition if \|df/dt\| > 0.25 max\|df/dt\| |
| `refine` | true | least-squares (Levenberg–Marquardt) fit of the pass-by curve |
| `temp_c` | 20 °C | air temperature → speed of sound |
| `seed` | 7 | k-means seed |

Synthetic signal defaults (`synth.py`): f0 = 220 Hz with harmonics (1, 0.5, 0.25), d = 10 m,
6 s, fs = 16 kHz, T = 20 °C.

## S2. Full experiment tables

### E1: speed error vs SNR, 72 km/h, 10 seeds (mean ± std, %)

| SNR [dB] | none | parabolic | log-parabolic |
|---|---|---|---|
| −10 | 87.43 ± 157.49 | 81.62 ± 159.11 | 80.40 ± 159.27 |
| −5 | 10.48 ± 0.24 | 1.678 ± 0.123 | 0.256 ± 0.140 |
| 0 | 10.51 ± 0.17 | 1.642 ± 0.063 | 0.351 ± 0.080 |
| 5 | 10.55 ± 0.10 | 1.635 ± 0.038 | 0.382 ± 0.044 |
| 10 | 10.54 ± 0.07 | 1.636 ± 0.022 | 0.389 ± 0.025 |
| 15 | 10.53 ± 0.07 | 1.637 ± 0.011 | 0.389 ± 0.013 |
| 20 | 10.49 ± 0.04 | 1.640 ± 0.005 | 0.387 ± 0.006 |
| 30 | 10.48 ± 0.03 | 1.642 ± 0.002 | 0.385 ± 0.002 |

### E2: speed error vs FFT length, SNR 20 dB, 5 seeds (%)

| N | bin [Hz] | none | log-parabolic |
|---|---|---|---|
| 512 | 31.25 | 100.0 | 2.373 |
| 1024 | 15.63 | 32.55 | 1.622 |
| 2048 | 7.81 | 5.685 | 0.189 |
| 4096 | 3.91 | 10.52 | 0.389 |
| 8192 | 1.95 | 5.331 | 0.416 |
| 16384 | 0.98 | 0.262 | 0.783 |

### E3: speed error vs true speed, SNR 15 dB, 5 seeds (mean |error| %; plain and gated k-means are always biased low, the fit's bias sign is shown)

| v [km/h] | plain k-means | gated k-means | least-squares fit (bias) |
|---|---|---|---|
| 10 | 65.89 | 52.60 | 4.415 (−) |
| 20 | 44.33 | 19.20 | 3.111 (+) |
| 30 | 33.61 | 14.20 | 1.214 (−) |
| 40 | 26.32 | 9.71 | 0.850 (+) |
| 60 | 18.64 | 7.13 | 0.421 (+) |
| 80 | 14.47 | 5.31 | 0.179 (+) |
| 100 | 11.85 | 4.21 | 0.068 (+) |
| 120 | 9.97 | 3.50 | 0.146 (+) |
| 150 | 8.19 | 2.84 | 0.007 (−) |

### E4: floating-point precision and audio quantisation

Rounding of v(fa, fr) at v = 1 m/s: float16 (u = 4.88e−4) → 4.82e−2; float32 (u = 5.96e−8) →
1.14e−6; float64 (u = 1.11e−16) → 4.50e−17. The full sweep v = 0.1…60 m/s with κ and the measured
∂ln v/∂ln fa (= κ/2) is in `results/e4_precision.csv`.

| audio bits | 3 | 4 | 6 | 8 | 12 | 16 |
|---|---|---|---|---|---|---|
| speed error [%] | 49.35 | 0.431 | 0.388 | 0.384 | 0.384 | 0.384 |

### E5: central-difference half-stencil h, SNR 5 dB, 10 seeds

| h [frames] | 1 | 2 | 3 | 4 | 6 | 8 | 12 | 16 |
|---|---|---|---|---|---|---|---|---|
| slope error [%] | 1.27 | 1.99 | 2.20 | 3.43 | 8.39 | 12.00 | 21.21 | 30.81 |
| t_pass error [ms] | 49.1 | 34.2 | 24.3 | 21.1 | 40.5 | 40.3 | 30.7 | 36.1 |
| distance error [%] | 12.96 | 10.17 | 9.93 | 8.71 | 3.45 | 0.73 | 13.36 | 30.22 |

### E6: assumed air temperature (truth 20 °C)

| T [°C] | −10 | −5 | 0 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | 40 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| measured [%] | −5.62 | −4.73 | −3.85 | −2.97 | −2.10 | −1.24 | −0.39 | +0.46 | +1.29 | +2.13 | +2.95 |
| c-ratio prediction [%] | −5.25 | −4.36 | −3.47 | −2.59 | −1.72 | −0.86 | 0.00 | +0.85 | +1.69 | +2.53 | +3.35 |

## S3. Web application

`code/web` is a React app built with AI assistance (see the report's AI Usage section). It
contains a JavaScript port of the same estimator, running in a Web Worker in the browser.
Pages: Dashboard (benchmark results E1–E6 and a 3-D spectrogram), Analyzer (upload a recording,
tune parameters, export CSV/PDF), Method (model and equations). It is not needed to reproduce the
report; run instructions are in `README_datunashvili_anzor.md`.
