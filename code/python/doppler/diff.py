"""Smoothing and finite-difference differentiation of the frequency track."""

from __future__ import annotations

import numpy as np


def median_filter(y: np.ndarray, width: int) -> np.ndarray:
    """Running median with edge replication (width must be odd; 1 = off)."""
    y = np.asarray(y, dtype=np.float64)
    if width <= 1:
        return y.copy()
    if width % 2 == 0:
        width += 1
    half = width // 2
    padded = np.pad(y, half, mode="edge")
    windows = np.lib.stride_tricks.sliding_window_view(padded, width)
    return np.median(windows, axis=1)


def central_difference(y: np.ndarray, t: np.ndarray, step: int = 1) -> np.ndarray:
    """dy/dt with a symmetric stencil of +-step samples on a (possibly
    non-uniform) grid; automatically one-sided at the ends.

    Error model for uniform spacing h = step * dt:
        truncation  ~ (h^2 / 6) |y'''|      (decreases with step)
        noise       ~ sigma / (sqrt(2) h)   (increases as step shrinks)
    so the total error has an optimal step -- measured in experiment E5.
    """
    y = np.asarray(y, dtype=np.float64)
    t = np.asarray(t, dtype=np.float64)
    n = len(y)
    i = np.arange(n)
    lo = np.clip(i - step, 0, n - 1)
    hi = np.clip(i + step, 0, n - 1)
    return (y[hi] - y[lo]) / (t[hi] - t[lo])
