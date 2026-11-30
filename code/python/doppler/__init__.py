"""Doppler pass-by speed estimation from a single microphone recording.

Pipeline
--------
1. STFT magnitude spectrogram (Hann window)              -> spectral.py
2. Dominant-tone peak per frame + parabolic interpolation -> spectral.py   (interpolation / approximation)
3. Median smoothing + finite-difference derivative df/dt  -> diff.py       (numerical differentiation)
4. k-means (k = 2) on frequencies -> approach / recede    -> kmeans.py     (clustering, vector norms)
5. v = c (f_a - f_r) / (f_a + f_r)                        -> estimator.py  (conditioning, floating point)

Synthetic recordings with an exactly known speed are produced by synth.py.
"""

from .synth import speed_of_sound, synth_passby
from .estimator import EstimatorParams, estimate_speed, speed_from_frequencies, condition_number

__all__ = [
    "speed_of_sound",
    "synth_passby",
    "EstimatorParams",
    "estimate_speed",
    "speed_from_frequencies",
    "condition_number",
]
