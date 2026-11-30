"""End-to-end pass-by speed estimator."""

from __future__ import annotations

from dataclasses import dataclass, asdict

import numpy as np

from .diff import central_difference, median_filter
from .fit import fit_passby
from .kmeans import kmeans
from .spectral import auto_nfft, peak_track, stft_band
from .synth import speed_of_sound


@dataclass
class EstimatorParams:
    n_fft: int | None = None        # None -> auto (~0.2 s window)
    hop: int | None = None          # None -> n_fft // 8
    f_min: float = 60.0             # search band for the dominant tone [Hz]
    f_max: float = 2000.0
    interp: str = "log-parabolic"   # 'none' | 'parabolic' | 'log-parabolic'
    gate_db: float = 25.0           # drop frames this far below the loudest one
    median: int = 5                 # running-median width (frames)
    diff_step: int = 2              # finite-difference half-stencil (frames)
    gated: bool = True              # exclude the transition before clustering
    gate_slope: float = 0.25        # |df/dt| threshold relative to max |df/dt|
    refine: bool = True             # least-squares fit of the full pass-by curve
    temp_c: float = 20.0            # air temperature -> speed of sound
    seed: int = 7                   # k-means seed (deterministic)

    def to_dict(self):
        return asdict(self)


def speed_from_frequencies(fa, fr, c):
    """Doppler inversion for a source passing a stationary observer:
        fa = f0 c/(c - v),  fr = f0 c/(c + v)  =>  v = c (fa - fr)/(fa + fr).
    The unknown source frequency f0 cancels out."""
    return c * (fa - fr) / (fa + fr)


def condition_number(fa, fr):
    """Relative 1-norm condition number of v(fa, fr):
        kappa = |d ln v / d ln fa| + |d ln v / d ln fr| = 4 fa fr / (fa^2 - fr^2)  ~  c / v.
    A relative frequency error eps produces up to kappa * eps relative speed error."""
    den = fa * fa - fr * fr
    if den == 0:            # both clusters in the same bin: no measurable shift
        return float("inf")
    return 4.0 * fa * fr / den


def estimate_speed(x, fs, params: EstimatorParams | None = None) -> dict:
    p = params or EstimatorParams()
    n_fft = p.n_fft or auto_nfft(fs)
    hop = p.hop or max(1, n_fft // 8)
    c = speed_of_sound(p.temp_c)

    # 1-2) spectrogram + interpolated spectral peak
    times, mags, k_min, k_max = stft_band(x, fs, n_fft, hop, p.f_min, p.f_max)
    freqs, energy = peak_track(times, mags, k_min, fs, n_fft, p.interp)

    # energy gate: keep frames where the vehicle is audible
    valid = energy >= energy.max() * 10.0 ** (-p.gate_db / 10.0)
    t_v = times[valid]
    f_v = median_filter(freqs[valid], p.median)
    if len(f_v) < 8:
        raise ValueError("too few audible frames")

    # 3) numerical differentiation -> pass time and transition width
    dfdt = central_difference(f_v, t_v, p.diff_step)
    i_pass = int(np.argmin(dfdt))
    slope = float(dfdt[i_pass])

    # 4) k-means on the frequencies (optionally ignoring the steep transition)
    keep = np.ones(len(f_v), dtype=bool)
    if p.gated and slope < 0:
        keep = np.abs(dfdt) < p.gate_slope * abs(slope)
        if keep.sum() < 6:
            keep[:] = True
    km = kmeans(f_v[keep], k=2, n_init=5, seed=p.seed)
    cent = km["centroids"][:, 0]
    hi = int(np.argmax(cent))
    fa, fr = float(cent[hi]), float(cent[1 - hi])
    labels = np.full(len(f_v), -1)                 # -1 = excluded transition
    labels[keep] = np.where(km["labels"] == hi, 0, 1)   # 0 approach, 1 recede

    # 5) clustering-only estimate + distance from the derivative
    v_km = float(speed_from_frequencies(fa, fr, c))
    f0_km = 2.0 * fa * fr / (fa + fr)              # harmonic mean = emitted tone
    d_deriv = float(-f0_km * v_km ** 2 / (c * slope)) if slope < 0 else float("nan")

    # 6) least-squares refinement of the whole curve (removes plateau bias)
    fit = None
    if p.refine and slope < 0:
        H0 = (fa - fr) / 2
        tau0 = float(np.clip(H0 / abs(slope), 0.05, 10.0))
        fit = fit_passby(t_v, f_v, [(fa + fr) / 2, H0, t_v[i_pass], tau0])
        if not (fit["H"] > 0 and fit["M"] > fit["H"] and np.isfinite(fit["tau"])):
            fit = None
    fa_f, fr_f = (fit["M"] + fit["H"], fit["M"] - fit["H"]) if fit else (fa, fr)
    v = float(speed_from_frequencies(fa_f, fr_f, c))
    f0 = 2.0 * fa_f * fr_f / (fa_f + fr_f)
    d_est = v * fit["tau"] if fit else d_deriv

    t_app = t_v[labels == 0].mean() if np.any(labels == 0) else np.nan
    t_rec = t_v[labels == 1].mean() if np.any(labels == 1) else np.nan
    warnings = []
    if not (t_app < t_rec):
        warnings.append("high-frequency cluster is not before the low one: not a clean pass-by")
    if v < 0.5:
        warnings.append("very small Doppler shift: speed is ill-conditioned (kappa ~ c/v)")

    return {
        "params": {**p.to_dict(), "n_fft": n_fft, "hop": hop},
        "c": c,
        "times": t_v,
        "track": f_v,
        "track_raw": freqs[valid],
        "dfdt": dfdt,
        "labels": labels,
        "fa": fa_f,
        "fr": fr_f,
        "f0": f0,
        "v_mps": v,
        "v_kmh": v * 3.6,
        "kmeans": {"fa": fa, "fr": fr, "v_kmh": v_km * 3.6},
        "fit": fit,
        "t_pass": float(t_v[i_pass]),
        "slope": slope,
        "d_est": float(d_est),
        "d_deriv": d_deriv,
        "kappa": float(condition_number(fa_f, fr_f)),
        "inertia": km["inertia"],
        "iterations": km["iterations"],
        "frames_used": int(keep.sum()),
        "frames_total": int(len(times)),
        "bin_hz": fs / n_fft,
        "warnings": warnings,
        # for plots
        "spec_times": times,
        "spec_mags": mags[:, 1:-1],
        "spec_freqs": (np.arange(k_min, k_max + 1)) * fs / n_fft,
    }
