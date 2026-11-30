"""Reproduce every table, figure and log used in the report.

    python code/python/run_all.py            (from the project root)

Writes  data/*.wav          synthetic pass-by recordings (ground truth in data/ground_truth.csv)
        results/*.png       figures
        results/*.csv       tables
        results/results.json, results/run_log.txt
Deterministic: every random number comes from a fixed seed.
"""

from __future__ import annotations

import csv
import json
import sys
import time
from fractions import Fraction
from pathlib import Path

import numpy as np
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from scipy.io import wavfile  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from doppler import (  # noqa: E402
    EstimatorParams,
    condition_number,
    estimate_speed,
    speed_from_frequencies,
    speed_of_sound,
    synth_passby,
)

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
RES = ROOT / "results"
DATA.mkdir(exist_ok=True)
RES.mkdir(exist_ok=True)

LOG_LINES: list[str] = []


def log(msg: str) -> None:
    print(msg)
    LOG_LINES.append(msg)


def rel_err(v_est, v_true):
    return abs(v_est - v_true) / v_true * 100.0


def run_once(speed_kmh=72.0, snr_db=20.0, seed=0, synth_kw=None, **params):
    """Synthesise one pass-by and estimate its speed. Returns (truth, estimate)."""
    sig = synth_passby(speed_kmh=speed_kmh, snr_db=snr_db, seed=seed, **(synth_kw or {}))
    est = estimate_speed(sig["x"], sig["fs"], EstimatorParams(**params))
    return sig, est


def write_csv(name, header, rows):
    with open(RES / name, "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(header)
        w.writerows(rows)


def save_wav(path, x, fs):
    peak = np.max(np.abs(x)) or 1.0
    wavfile.write(path, fs, np.int16(np.round(x / peak * 0.9 * 32767)))


# ---------------------------------------------------------------------------
# E0  demonstration run + data files
# ---------------------------------------------------------------------------
def e0_demo(out):
    log("E0  demo pass-by at 72 km/h, SNR 15 dB")
    sig, est = run_once(72.0, 15.0, seed=1)
    log(f"    true v = {sig['v_true']*3.6:.3f} km/h, estimated = {est['v_kmh']:.3f} km/h, "
        f"error = {rel_err(est['v_mps'], sig['v_true']):.3f} %")
    log(f"    fa = {est['fa']:.3f} Hz (true {sig['fa_true']:.3f}), fr = {est['fr']:.3f} Hz (true {sig['fr_true']:.3f})")
    log(f"    t_pass = {est['t_pass']:.3f} s (true {sig['t_pass_true']:.3f}), d_est = {est['d_est']:.2f} m (true {sig['d']:.2f})")

    fig, ax = plt.subplots(3, 1, figsize=(7.5, 8.2), sharex=True)
    S = 20 * np.log10(est["spec_mags"].T + 1e-12)
    ax[0].pcolormesh(est["spec_times"], est["spec_freqs"], S, shading="auto",
                     vmin=S.max() - 60, vmax=S.max(), cmap="magma")
    ax[0].set_ylim(100, 900)
    ax[0].set_ylabel("frequency [Hz]")
    ax[0].set_title("Spectrogram (fundamental + 2 harmonics)")
    for lab, col, name in ((0, "tab:orange", "approach"), (1, "tab:blue", "recede"), (-1, "0.6", "transition (excluded)")):
        m = est["labels"] == lab
        ax[1].plot(est["times"][m], est["track"][m], ".", color=col, ms=4, label=name)
    ax[1].plot(sig["t"], sig["f_true"], "k-", lw=0.8, label="exact f(t)")
    if est["fit"]:
        from doppler.fit import passby_model
        fp = est["fit"]
        ax[1].plot(est["times"], passby_model([fp["M"], fp["H"], fp["tc"], fp["tau"]], est["times"]),
                   color="tab:red", lw=1.2, ls="--", label="least-squares fit")
    ax[1].axhline(est["fa"], color="tab:orange", ls="--", lw=0.8)
    ax[1].axhline(est["fr"], color="tab:blue", ls="--", lw=0.8)
    ax[1].set_ylabel("peak frequency [Hz]")
    ax[1].legend(fontsize=8, loc="upper right")
    ax[1].set_title("Interpolated peak track and k-means clusters")
    ax[2].plot(est["times"], est["dfdt"], color="tab:red", lw=1)
    ax[2].plot(sig["t"], np.gradient(sig["f_true"], sig["t"]), "k-", lw=0.8, label="exact df/dt")
    ax[2].axvline(est["t_pass"], color="0.4", ls=":")
    ax[2].set_ylabel("df/dt [Hz/s]")
    ax[2].set_xlabel("time [s]")
    ax[2].legend(fontsize=8)
    ax[2].set_title("Central-difference derivative (minimum = pass time)")
    fig.tight_layout()
    fig.savefig(RES / "fig_e0_demo.png", dpi=150)
    plt.close(fig)

    # sample recordings with ground truth
    rows = []
    for i, kmh in enumerate((40, 80, 120)):
        s = synth_passby(speed_kmh=kmh, snr_db=15, seed=100 + i, f0=180 + 40 * i, d=8 + 4 * i)
        name = f"synthetic_passby_{kmh}kmh.wav"
        save_wav(DATA / name, s["x"], s["fs"])
        rows.append([name, kmh, s["f0"], s["d"], 15, s["fs"], 100 + i])
    write_csv("../data/ground_truth.csv", ["file", "speed_kmh", "f0_hz", "distance_m", "snr_db", "fs", "seed"], rows)

    out["demo"] = {
        "v_true_kmh": sig["v_true"] * 3.6, "v_est_kmh": est["v_kmh"],
        "fa": est["fa"], "fr": est["fr"], "fa_true": sig["fa_true"], "fr_true": sig["fr_true"],
        "t_pass": est["t_pass"], "t_pass_true": sig["t_pass_true"],
        "d_est": est["d_est"], "d_true": sig["d"], "kappa": est["kappa"],
    }


# ---------------------------------------------------------------------------
# E1  noise sensitivity x interpolation method
# ---------------------------------------------------------------------------
def e1_snr(out):
    log("E1  error vs SNR for three peak-interpolation methods (10 seeds each)")
    snrs = [-10, -5, 0, 5, 10, 15, 20, 30]
    methods = ["none", "parabolic", "log-parabolic"]
    rows, table = [], {m: [] for m in methods}
    for m in methods:
        for snr in snrs:
            errs = [rel_err(run_once(72, snr, seed=s, interp=m)[1]["v_mps"], 20.0) for s in range(10)]
            table[m].append([float(np.mean(errs)), float(np.std(errs))])
            rows.append([m, snr, np.mean(errs), np.std(errs), np.max(errs)])
            log(f"    {m:>14s}  SNR {snr:>4d} dB  mean |err| {np.mean(errs):7.3f} %  (std {np.std(errs):.3f})")
    write_csv("e1_snr.csv", ["method", "snr_db", "mean_abs_err_pct", "std_pct", "max_pct"], rows)
    fig, ax = plt.subplots(figsize=(6.5, 4))
    for m in methods:
        a = np.array(table[m])
        ax.errorbar(snrs, a[:, 0], yerr=a[:, 1], marker="o", capsize=3, label=m)
    ax.set_yscale("log")
    ax.set_xlabel("SNR [dB]")
    ax.set_ylabel("mean |relative speed error| [%]")
    ax.set_title("E1: noise sensitivity (v = 72 km/h)")
    ax.grid(alpha=0.3, which="both")
    ax.legend()
    fig.tight_layout()
    fig.savefig(RES / "fig_e1_snr.png", dpi=150)
    plt.close(fig)
    out["e1_snr"] = {"snr_db": snrs, "methods": table}


# ---------------------------------------------------------------------------
# E2  FFT window length (frequency resolution vs time resolution)
# ---------------------------------------------------------------------------
def e2_window(out):
    log("E2  error vs FFT length")
    sizes = [512, 1024, 2048, 4096, 8192, 16384]
    methods = ["none", "log-parabolic"]
    rows, table = [], {m: [] for m in methods}
    for m in methods:
        for n in sizes:
            errs = [rel_err(run_once(72, 20, seed=s, n_fft=n, interp=m)[1]["v_mps"], 20.0) for s in range(5)]
            table[m].append(float(np.mean(errs)))
            rows.append([m, n, 16000 / n, np.mean(errs)])
            log(f"    {m:>14s}  N={n:>6d} (bin {16000/n:6.2f} Hz)  mean |err| {np.mean(errs):7.3f} %")
    write_csv("e2_window.csv", ["method", "n_fft", "bin_hz", "mean_abs_err_pct"], rows)
    fig, ax = plt.subplots(figsize=(6.5, 4))
    for m in methods:
        ax.plot(sizes, table[m], marker="o", label=m)
    ax.set_xscale("log", base=2)
    ax.set_yscale("log")
    ax.set_xlabel("FFT length N (fs = 16 kHz)")
    ax.set_ylabel("mean |relative speed error| [%]")
    ax.set_title("E2: window length trade-off")
    ax.grid(alpha=0.3, which="both")
    ax.legend()
    fig.tight_layout()
    fig.savefig(RES / "fig_e2_window.png", dpi=150)
    plt.close(fig)
    out["e2_window"] = {"n_fft": sizes, "methods": table}


# ---------------------------------------------------------------------------
# E3  true speed sweep: plain k-means vs derivative-gated k-means
# ---------------------------------------------------------------------------
def e3_speed(out):
    log("E3  error vs true speed: plain k-means, gated k-means, least-squares fit")
    speeds = [10, 20, 30, 40, 60, 80, 100, 120, 150]
    table = {"plain": [], "gated": [], "fit": []}
    rows = []
    for kmh in speeds:
        plain = [run_once(kmh, 15, seed=s, gated=False, refine=False)[1]["kmeans"]["v_kmh"] for s in range(5)]
        full = [run_once(kmh, 15, seed=s)[1] for s in range(5)]
        for key, est_v in (("plain", plain), ("gated", [e["kmeans"]["v_kmh"] for e in full]),
                           ("fit", [e["v_kmh"] for e in full])):
            bias = float(np.mean(est_v) - kmh) / kmh * 100
            mae = float(np.mean([abs(e - kmh) / kmh * 100 for e in est_v]))
            table[key].append([mae, bias])
            rows.append([key, kmh, mae, bias])
            log(f"    {key:>6s}  v={kmh:>4d} km/h  mean |err| {mae:6.3f} %  bias {bias:+7.3f} %")
    write_csv("e3_speed.csv", ["clustering", "speed_kmh", "mean_abs_err_pct", "bias_pct"], rows)
    fig, ax = plt.subplots(figsize=(6.5, 4))
    labels = {"plain": "plain k-means", "gated": "derivative-gated k-means", "fit": "k-means + least-squares fit"}
    for key in table:
        ax.plot(speeds, np.array(table[key])[:, 1], marker="o", label=labels[key])
    ax.axhline(0, color="k", lw=0.6)
    ax.set_xlabel("true speed [km/h]")
    ax.set_ylabel("relative bias [%]")
    ax.set_title("E3: plateau bias of clustering and its removal by curve fitting")
    ax.grid(alpha=0.3)
    ax.legend()
    fig.tight_layout()
    fig.savefig(RES / "fig_e3_speed.png", dpi=150)
    plt.close(fig)
    out["e3_speed"] = {"speed_kmh": speeds, "table": table}


# ---------------------------------------------------------------------------
# E4  floating point & conditioning
# ---------------------------------------------------------------------------
def e4_precision(out):
    log("E4  conditioning of v(fa, fr) and floating-point precision")
    f0, c = 220.0, speed_of_sound(20.0)
    speeds = np.logspace(-1, np.log10(60), 22)                 # m/s
    dtypes = {"float16": np.float16, "float32": np.float32, "float64": np.float64}
    rows, table = [], {k: [] for k in dtypes}
    kappas, sens = [], []
    for v in speeds:
        fa, fr = f0 * c / (c - v), f0 * c / (c + v)
        exact = Fraction(c) * (Fraction(fa) - Fraction(fr)) / (Fraction(fa) + Fraction(fr))
        kap = condition_number(fa, fr)
        kappas.append(float(kap))
        for name, dt in dtypes.items():
            fa_p, fr_p, c_p = dt(fa), dt(fr), dt(c)
            v_p = c_p * (fa_p - fr_p) / (fa_p + fr_p)               # evaluated in that precision
            e = abs(Fraction(float(v_p)) - exact) / exact
            table[name].append(float(e))
        # empirical sensitivity: perturb fa by 0.1 %
        delta = 1e-3
        v_pert = speed_from_frequencies(fa * (1 + delta), fr, c)
        sens.append(float(abs(v_pert - v) / v / delta))
        rows.append([v, kap, sens[-1]] + [table[n][-1] for n in dtypes])
    write_csv("e4_precision.csv", ["v_mps", "kappa", "measured_dlnv_dlnfa", "err_f16", "err_f32", "err_f64"], rows)
    for name, dt in dtypes.items():
        u = np.finfo(dt).eps / 2
        log(f"    {name}: unit roundoff {u:.2e}; rel. error at v=1 m/s ~ {np.interp(1, speeds, table[name]):.2e}")

    # input quantisation of the audio itself (whole pipeline)
    bits = [3, 4, 6, 8, 12, 16]
    q_err = []
    for b in bits:
        errs = []
        for s in range(5):
            sig = synth_passby(72, snr_db=60, seed=s)
            x = sig["x"] / np.max(np.abs(sig["x"]))
            levels = 2 ** (b - 1) - 1
            xq = np.round(x * levels) / levels
            est = estimate_speed(xq, sig["fs"], EstimatorParams())
            errs.append(rel_err(est["v_mps"], sig["v_true"]))
        q_err.append(float(np.mean(errs)))
        log(f"    audio quantised to {b:>2d} bits: mean |err| {q_err[-1]:.4f} %")
    write_csv("e4_quantisation.csv", ["bits", "mean_abs_err_pct"], list(zip(bits, q_err)))

    fig, ax = plt.subplots(1, 2, figsize=(10, 4))
    for name, dt in dtypes.items():
        ax[0].loglog(speeds, np.maximum(table[name], 1e-18), "o-", ms=3, label=f"{name} measured")
        ax[0].loglog(speeds, np.array(kappas) * np.finfo(dt).eps, "--", lw=0.8, label=f"{name} bound kappa*eps")
    ax[0].set_xlabel("v [m/s]")
    ax[0].set_ylabel("relative error of v")
    ax[0].set_title("E4a: error grows like kappa ~ c/v")
    ax[0].grid(alpha=0.3, which="both")
    ax[0].legend(fontsize=7)
    ax[1].plot(bits, q_err, "o-")
    ax[1].set_yscale("log")
    ax[1].set_xlabel("audio quantisation [bits]")
    ax[1].set_ylabel("mean |relative speed error| [%]")
    ax[1].set_title("E4b: input precision")
    ax[1].grid(alpha=0.3, which="both")
    fig.tight_layout()
    fig.savefig(RES / "fig_e4_precision.png", dpi=150)
    plt.close(fig)
    out["e4_precision"] = {"v_mps": speeds.tolist(), "kappa": kappas, "sensitivity_fa": sens,
                           "errors": table, "quant_bits": bits, "quant_err": q_err}


# ---------------------------------------------------------------------------
# E5  finite-difference step: truncation vs noise amplification
# ---------------------------------------------------------------------------
def e5_diff_step(out):
    log("E5  derivative step size (SNR 5 dB, 10 seeds)")
    steps = [1, 2, 3, 4, 6, 8, 12, 16]
    rows, slope_e, tpass_e, d_e = [], [], [], []
    for h in steps:
        se, te, de = [], [], []
        for s in range(10):
            sig, est = run_once(72, 5, seed=s, diff_step=h)
            se.append(abs(est["slope"] - sig["slope_true"]) / abs(sig["slope_true"]) * 100)
            te.append(abs(est["t_pass"] - sig["t_pass_true"]) * 1000)
            de.append(abs(est["d_deriv"] - sig["d"]) / sig["d"] * 100)   # derivative-based distance
        slope_e.append(float(np.mean(se)))
        tpass_e.append(float(np.mean(te)))
        d_e.append(float(np.mean(de)))
        rows.append([h, slope_e[-1], tpass_e[-1], d_e[-1]])
        log(f"    step {h:>2d}: slope err {slope_e[-1]:7.2f} %  t_pass err {tpass_e[-1]:7.1f} ms  distance err {d_e[-1]:7.2f} %")
    write_csv("e5_diff_step.csv", ["step_frames", "slope_err_pct", "t_pass_err_ms", "distance_err_pct"], rows)
    fig, ax = plt.subplots(figsize=(6.5, 4))
    ax.plot(steps, slope_e, "o-", label="slope df/dt at pass [%]")
    ax.plot(steps, d_e, "s-", label="closest distance d [%]")
    ax.set_xlabel("half-stencil h [frames]")
    ax.set_ylabel("mean relative error [%]")
    ax.set_title("E5: noise amplification (small h) vs smoothing bias (large h)")
    ax.grid(alpha=0.3)
    ax.legend()
    fig.tight_layout()
    fig.savefig(RES / "fig_e5_diff_step.png", dpi=150)
    plt.close(fig)
    out["e5_diff_step"] = {"steps": steps, "slope_err": slope_e, "t_pass_err_ms": tpass_e, "d_err": d_e}


# ---------------------------------------------------------------------------
# E6  parameter perturbation: wrong air temperature
# ---------------------------------------------------------------------------
def e6_temperature(out):
    log("E6  assumed air temperature (truth 20 C)")
    temps = [-10, -5, 0, 5, 10, 15, 20, 25, 30, 35, 40]
    rows, meas, theo = [], [], []
    for T in temps:
        sig, est = run_once(72, 20, seed=0, temp_c=T)
        meas.append(float((est["v_mps"] - sig["v_true"]) / sig["v_true"] * 100))
        theo.append(float((speed_of_sound(T) / speed_of_sound(20) - 1) * 100))
        rows.append([T, meas[-1], theo[-1]])
        log(f"    assumed {T:>4d} C: speed error {meas[-1]:+6.3f} %  (c-ratio prediction {theo[-1]:+6.3f} %)")
    write_csv("e6_temperature.csv", ["assumed_temp_c", "speed_err_pct", "predicted_pct"], rows)
    fig, ax = plt.subplots(figsize=(6.5, 4))
    ax.plot(temps, meas, "o", label="measured")
    ax.plot(temps, theo, "-", label="prediction c(T)/c(20 C) - 1")
    ax.set_xlabel("assumed temperature [C]")
    ax.set_ylabel("speed error [%]")
    ax.set_title("E6: sensitivity to the speed of sound")
    ax.grid(alpha=0.3)
    ax.legend()
    fig.tight_layout()
    fig.savefig(RES / "fig_e6_temperature.png", dpi=150)
    plt.close(fig)
    out["e6_temperature"] = {"temps": temps, "measured": meas, "predicted": theo}


def main():
    t0 = time.perf_counter()
    log(f"numpy {np.__version__}, python {sys.version.split()[0]}")
    out: dict = {}
    for exp in (e0_demo, e1_snr, e2_window, e3_speed, e4_precision, e5_diff_step, e6_temperature):
        t = time.perf_counter()
        exp(out)
        log(f"    ({time.perf_counter() - t:.1f} s)")
    total = time.perf_counter() - t0
    log(f"TOTAL run time {total:.1f} s")
    out["runtime_s"] = total
    (RES / "results.json").write_text(json.dumps(out, indent=2))
    (RES / "run_log.txt").write_text("\n".join(LOG_LINES) + "\n")


if __name__ == "__main__":
    main()
