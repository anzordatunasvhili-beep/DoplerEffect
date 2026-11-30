"""Short-time Fourier transform and sub-bin spectral peak interpolation."""

from __future__ import annotations

import numpy as np

_TINY = 1e-300


def hann(n: int) -> np.ndarray:
    """Periodic Hann window (the right choice for spectral analysis)."""
    k = np.arange(n)
    return 0.5 - 0.5 * np.cos(2 * np.pi * k / n)


def auto_nfft(fs: float) -> int:
    """FFT length whose window lasts about 0.2 s (power of two)."""
    return int(2 ** round(np.log2(fs * 0.2)))


def stft_band(x, fs, n_fft, hop, f_min, f_max, chunk=256):
    """Magnitude STFT restricted to the analysis band.

    Returns
    -------
    times : (n_frames,) frame centre times [s]
    mags  : (n_frames, n_band + 2) magnitudes of bins k_min-1 ... k_max+1
            (one guard bin on each side so the peak can always be interpolated)
    k_min, k_max : first / last bin of the search band
    """
    x = np.asarray(x, dtype=np.float64)
    n = len(x)
    if n < n_fft + 8 * hop:
        raise ValueError("recording too short for the chosen FFT length")
    n_frames = 1 + (n - n_fft) // hop
    w = hann(n_fft)
    k_min = max(1, int(np.ceil(f_min * n_fft / fs)))
    k_max = min(n_fft // 2 - 1, int(np.floor(f_max * n_fft / fs)))
    if k_max <= k_min + 2:
        raise ValueError("frequency band too narrow for this FFT length")

    mags = np.empty((n_frames, k_max - k_min + 3))
    offsets = np.arange(n_fft)[None, :]
    for start in range(0, n_frames, chunk):      # chunking keeps memory bounded
        stop = min(start + chunk, n_frames)
        idx = (np.arange(start, stop) * hop)[:, None] + offsets
        spec = np.abs(np.fft.rfft(x[idx] * w, axis=1))
        mags[start:stop] = spec[:, k_min - 1 : k_max + 2]
    times = (np.arange(n_frames) * hop + n_fft / 2) / fs
    return times, mags, k_min, k_max


def parabolic_offset(alpha, beta, gamma, method="log-parabolic"):
    """Vertex offset p in [-0.5, 0.5] of the parabola through 3 bins.

    The peak bin has value beta, its neighbours alpha (left) and gamma (right).
    p = 0.5 (alpha - gamma) / (alpha - 2 beta + gamma)

    method: 'none'           -> p = 0 (bin-centre estimate)
            'parabolic'      -> parabola through linear magnitudes
            'log-parabolic'  -> parabola through log magnitudes (exact for a
                                Gaussian main lobe, ~Hann; much smaller bias)
    """
    alpha = np.asarray(alpha, dtype=np.float64)
    if method == "none":
        return np.zeros_like(alpha)
    beta = np.asarray(beta, dtype=np.float64)
    gamma = np.asarray(gamma, dtype=np.float64)
    if method == "log-parabolic":
        alpha, beta, gamma = (np.log(np.maximum(v, _TINY)) for v in (alpha, beta, gamma))
    elif method != "parabolic":
        raise ValueError(f"unknown interpolation method {method!r}")
    den = alpha - 2.0 * beta + gamma
    safe = np.abs(den) > 1e-12
    p = np.where(safe, 0.5 * (alpha - gamma) / np.where(safe, den, 1.0), 0.0)
    return np.clip(p, -0.5, 0.5)


def peak_track(times, mags, k_min, fs, n_fft, method="log-parabolic"):
    """Dominant frequency per frame with sub-bin refinement."""
    core = mags[:, 1:-1]
    j = np.argmax(core, axis=1)                    # index inside the band
    rows = np.arange(len(j))
    alpha = mags[rows, j]                          # left neighbour  (offset by guard bin)
    beta = mags[rows, j + 1]
    gamma = mags[rows, j + 2]
    p = parabolic_offset(alpha, beta, gamma, method)
    freqs = (k_min + j + p) * fs / n_fft
    energy = np.sum(core ** 2, axis=1)
    return freqs, energy
