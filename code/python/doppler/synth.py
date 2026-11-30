"""Physically exact synthetic pass-by recordings (ground truth for error analysis).

A point source moves on a straight line x(tau) = v (tau - t0) at perpendicular
distance d from a stationary microphone and emits a harmonic tone with
fundamental f0. Sound emitted at time tau reaches the microphone at

    t = tau + r(tau) / c,   r(tau) = sqrt(v^2 (tau - t0)^2 + d^2).

With u = tau - t0 and s = t - t0 this is the quadratic
    (c^2 - v^2) u^2 - 2 c^2 s u + c^2 s^2 - d^2 = 0,
whose smaller root (tau < t) is the retarded (emission) time. The received
phase is 2*pi*f0*tau(t), so the instantaneous frequency is f0 * dtau/dt.
"""

from __future__ import annotations

import numpy as np


def speed_of_sound(temp_c: float) -> float:
    """Speed of sound in dry air [m/s] at temperature temp_c [deg C]."""
    return 331.3 * np.sqrt(1.0 + temp_c / 273.15)


def synth_passby(
    speed_kmh: float = 72.0,
    f0: float = 220.0,
    d: float = 10.0,
    duration: float = 6.0,
    fs: int = 16000,
    snr_db: float = 20.0,
    harmonics: tuple[float, ...] = (1.0, 0.5, 0.25),
    temp_c: float = 20.0,
    seed: int = 0,
) -> dict:
    """Generate a pass-by recording with known ground truth.

    Returns a dict with the signal ``x`` (float64), ``fs``, the exact
    instantaneous frequency ``f_true`` per sample and the exact plateau
    frequencies ``fa_true`` (approach) / ``fr_true`` (recede).
    """
    rng = np.random.default_rng(seed)
    v = speed_kmh / 3.6
    c = speed_of_sound(temp_c)
    n = int(round(duration * fs))
    t = np.arange(n) / fs
    t0 = duration / 2.0                       # emission time of closest approach

    # --- retarded time (closed-form root of the quadratic) -----------------
    s = t - t0
    a = c * c - v * v
    disc = (c * s * v) ** 2 + a * d * d       # always > 0 for v < c
    u = (c * c * s - np.sqrt(disc)) / a       # smaller root -> tau < t
    tau = t0 + u
    r = np.sqrt((v * u) ** 2 + d * d)

    # --- harmonic source, spherical spreading 1/r ---------------------------
    phases = rng.uniform(0, 2 * np.pi, size=len(harmonics))
    x = np.zeros(n)
    for k, (amp, ph) in enumerate(zip(harmonics, phases), start=1):
        x += amp * np.sin(2 * np.pi * f0 * k * tau + ph)
    x *= d / r

    # exact instantaneous frequency of the fundamental: f0 * dtau/dt
    f_true = f0 / (1.0 + v * v * u / (r * c))

    # --- additive white Gaussian noise at the requested SNR -----------------
    p_sig = np.mean(x ** 2)
    p_noise = p_sig / 10.0 ** (snr_db / 10.0)
    x = x + rng.normal(0.0, np.sqrt(p_noise), size=n)

    return {
        "x": x,
        "fs": fs,
        "t": t,
        "f_true": f_true,
        "fa_true": f0 * c / (c - v),
        "fr_true": f0 * c / (c + v),
        "v_true": v,
        "c": c,
        "f0": f0,
        "d": d,
        # the closest-approach sound arrives d/c after it was emitted
        "t_pass_true": t0 + d / c,
        # exact minimum slope (sample-rate central difference of f_true)
        "slope_true": float(np.min(np.gradient(f_true, t))),
    }
