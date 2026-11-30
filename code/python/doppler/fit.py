"""Least-squares approximation of the whole frequency track.

First-order Doppler model of a straight pass-by (v << c):

    f(t) = M - H * s / sqrt(s^2 + tau^2),   s = t - tc,   tau = d / v

The asymptotes are fa = M + H (approach) and fr = M - H (recede), hence
v = c H / M and d = v tau. Clustering alone averages frames that have not yet
reached the plateaus and is therefore biased low; fitting the curve to *all*
frames removes that bias. Solved with Levenberg-Marquardt using the analytic
Jacobian, initialised from the k-means centroids and the derivative minimum.
"""

from __future__ import annotations

import numpy as np


def passby_model(p, t):
    M, H, tc, tau = p
    s = t - tc
    return M - H * s / np.sqrt(s * s + tau * tau)


def passby_jacobian(p, t):
    """d model / d (M, H, tc, tau), shape (n, 4)."""
    M, H, tc, tau = p
    s = t - tc
    q2 = s * s + tau * tau
    q = np.sqrt(q2)
    q3 = q2 * q
    return np.column_stack([np.ones_like(t), -s / q, H * tau * tau / q3, H * s * tau / q3])


def fit_passby(t, f, p0, max_iter=80):
    """Levenberg-Marquardt. Returns dict(M, H, tc, tau, rms, iterations, cond)."""
    t = np.asarray(t, dtype=np.float64)
    f = np.asarray(f, dtype=np.float64)
    p = np.asarray(p0, dtype=np.float64)
    cost = lambda q: float(np.sum((f - passby_model(q, t)) ** 2))  # noqa: E731
    C, lam, it = cost(p), 1e-3, 0
    for it in range(1, max_iter + 1):
        J = passby_jacobian(p, t)
        r = f - passby_model(p, t)
        A, g = J.T @ J, J.T @ r
        accepted = False
        for _ in range(12):
            Ad = A + np.diag(lam * np.diag(A) + 1e-12)
            try:
                d = np.linalg.solve(Ad, g)
            except np.linalg.LinAlgError:
                lam *= 10
                continue
            pn = p + d
            pn[3] = abs(pn[3]) or 1e-3
            Cn = cost(pn)
            if Cn < C:
                rel = np.max(np.abs(d) / (np.abs(p) + 1e-9))
                drop = (C - Cn) / max(C, 1e-300)
                p, C, lam, accepted = pn, Cn, max(lam / 3, 1e-9), True
                if rel < 1e-7 or drop < 1e-12:
                    return _result(p, C, t, it)
                break
            lam *= 4
        if not accepted:
            break
    return _result(p, C, t, it)


def _result(p, C, t, it):
    J = passby_jacobian(p, t)
    return {"M": float(p[0]), "H": float(p[1]), "tc": float(p[2]), "tau": float(p[3]),
            "rms": float(np.sqrt(C / len(t))), "iterations": it,
            # 2-norm condition number of the Jacobian (sensitivity of the fit)
            "cond": float(np.linalg.cond(J))}
