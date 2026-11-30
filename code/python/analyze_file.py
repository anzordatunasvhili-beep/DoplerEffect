"""Estimate the speed of a vehicle from a real pass-by recording (WAV).

    python code/python/analyze_file.py data/my_recording.wav --temp 18 --fmin 80 --fmax 1500
    python code/python/analyze_file.py data/my_recording.wav --true-kmh 50   # with reference speed
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from doppler import EstimatorParams, estimate_speed  # noqa: E402


def load_wav(path):
    fs, x = wavfile.read(path)
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 2:                       # stereo -> mono
        x = x.mean(axis=1)
    peak = np.max(np.abs(x)) or 1.0
    return x / peak, fs


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("wav")
    ap.add_argument("--temp", type=float, default=20.0, help="air temperature [C]")
    ap.add_argument("--fmin", type=float, default=60.0)
    ap.add_argument("--fmax", type=float, default=2000.0)
    ap.add_argument("--nfft", type=int, default=None)
    ap.add_argument("--interp", default="log-parabolic", choices=["none", "parabolic", "log-parabolic"])
    ap.add_argument("--no-gate", action="store_true", help="cluster all frames (no derivative gating)")
    ap.add_argument("--true-kmh", type=float, default=None, help="reference speed for error report")
    a = ap.parse_args()

    x, fs = load_wav(a.wav)
    p = EstimatorParams(n_fft=a.nfft, f_min=a.fmin, f_max=a.fmax, interp=a.interp,
                        gated=not a.no_gate, temp_c=a.temp)
    r = estimate_speed(x, fs, p)
    print(f"file            {a.wav}  ({len(x)/fs:.2f} s @ {fs} Hz)")
    print(f"approach  f_a   {r['fa']:.3f} Hz")
    print(f"recede    f_r   {r['fr']:.3f} Hz")
    print(f"source    f0    {r['f0']:.3f} Hz")
    print(f"speed           {r['v_kmh']:.2f} km/h  ({r['v_mps']:.3f} m/s)")
    print(f"pass time       {r['t_pass']:.3f} s")
    print(f"closest dist.   {r['d_est']:.2f} m")
    print(f"condition kappa {r['kappa']:.1f}  (1 % frequency error -> up to {r['kappa']:.1f} % speed error)")
    if a.true_kmh:
        print(f"error vs ref.   {(r['v_kmh'] - a.true_kmh) / a.true_kmh * 100:+.2f} %")
    for w in r["warnings"]:
        print("WARNING:", w)


if __name__ == "__main__":
    main()
