# Estimating Vehicle Speed from Smartphone Pass-by Audio

Numerical Programming · Project 1 · Fall 2026 · **Anzor Datunashvili**

Doppler shift via **spectral peak interpolation**, **numerical differentiation** and **k-means clustering**,
refined by a **least-squares curve fit**, with quantitative error and sensitivity analysis.

## Structure

```
README_datunashvili_anzor.md
report/
  p1_np_datunashvili_anzor_report.tex / .pdf             main report (8 pages max, includes AI-usage section + declaration)
presentation/
  p1_np_datunashvili_anzor_presentation.tex / .pdf       8 slides, 10-minute defense
supplementary/
  p1_np_datunashvili_anzor_supplementary.md              full tables, parameters, web-app notes
vercel.json                 Vercel build config for the web app
code/
  python/                   reference implementation (produces all report results)
    doppler/                synth · spectral · diff · kmeans · fit · estimator
    run_all.py              runs experiments E0–E6 -> data/, results/
    analyze_file.py         CLI for a real WAV recording
    requirements.txt
  web/                      React visualisation app (JS port of the same algorithm)
data/                       synthetic recordings + ground_truth.csv (generated)
results/                    figures, CSV tables, results.json, run_log.txt (generated)
```

## Building the report and presentation

Both use pdfLaTeX (TeX Live or MiKTeX). Run each command twice so cross-references resolve:

```bash
cd report        && pdflatex p1_np_datunashvili_anzor_report.tex
cd presentation  && pdflatex p1_np_datunashvili_anzor_presentation.tex
```

Figures are read directly from `results/`, so run `run_all.py` first if `results/` is empty.

## Method

| Step | Technique | NP concept |
|---|---|---|
| STFT, Hann window, radix-2 FFT | spectrum per 0.2 s frame | — |
| peak + parabola through 3 log-magnitude bins | sub-bin frequency | interpolation / approximation |
| median smoothing + central difference df/dt | pass time, transition gating | numerical differentiation |
| k-means (k=2, k-means++, 2-norm) | approach fa / recede fr | clustering, vector norms |
| Levenberg–Marquardt fit of f(t) = M − H·s/√(s²+τ²) | removes plateau bias, distance d = vτ | approximation of data |
| v = c(fa − fr)/(fa + fr), κ = 4·fa·fr/(fa²−fr²) ≈ c/v | speed, conditioning | floating point, stability |

## Python (reference results)

Environment: Python ≥ 3.10, numpy, scipy, matplotlib.

```bash
pip install -r code/python/requirements.txt
python code/python/run_all.py                              # all experiments
python code/python/analyze_file.py data/synthetic_passby_80kmh.wav --true-kmh 80
```

Tested with Python 3.11.5, numpy 2.4.6, scipy 1.17.1, matplotlib 3.11.2 (Windows 11).
Measured total run time: **≈ 12 s**.

On the author's machine the environment is a virtual env in `.venv` (created from an existing Python 3.11),
run with `.venv\Scripts\python.exe code\python\run_all.py`.

Expected outputs: `data/synthetic_passby_{40,80,120}kmh.wav`, `data/ground_truth.csv`,
`results/fig_e0_demo.png … fig_e6_temperature.png`, `results/e1_snr.csv … e6_temperature.csv`,
`results/results.json`, `results/run_log.txt` (contains the total run time).
Deterministic: all randomness uses fixed seeds. Expected total run time: well under 10 minutes on a laptop.

| Experiment | Perturbation |
|---|---|
| E1 | noise SNR −10…30 dB × interpolation method (none / parabolic / log-parabolic) |
| E2 | FFT length 512…16384 |
| E3 | true speed 10…150 km/h: plain k-means vs gated k-means vs LS fit |
| E4 | float16/32/64 rounding vs κ·u bound; audio quantisation 3…16 bits |
| E5 | finite-difference step h (truncation vs noise amplification) |
| E6 | assumed air temperature −10…40 °C (speed of sound) |

## Web app (`code/web`)

React 19 + Vite + Tailwind CSS 4 + Highcharts + three.js + jsPDF, Google Material Symbols.
All computation runs client-side in a Web Worker; nothing is uploaded.

- **Dashboard** `/` — benchmark results (E1–E6), 3-D spectrogram terrain, PDF benchmark report.
- **Analyzer** `/analyze` — upload recordings (WAV/MP3/M4A/OGG), tune parameters, records list
  (stored in the browser), CSV export, per-recording PDF report. `/analyze?sample=80` loads a demo.
- **Method** `/method` — model, equations, experiments, sample downloads.

```bash
cd code/web
npm install
npm run dev        # http://localhost:5173
npm run data       # regenerate public/data/benchmark.json and public/samples/*.wav
npm run build      # production build -> code/web/dist
```

### Deploy on Vercel

Import the repository; the root `vercel.json` builds `code/web` and serves `code/web/dist` with SPA rewrites.
No settings need changing. (Alternatively set *Root Directory* to `code/web`; `code/web/vercel.json` handles rewrites.)

Highcharts is free for non-commercial / educational use.

## Submission notes

Do **not** include `code/web/node_modules` or `code/web/dist` in the zip (50 MB limit).
