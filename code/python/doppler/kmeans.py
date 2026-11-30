"""k-means clustering (Lloyd's algorithm, k-means++ seeding), from scratch."""

from __future__ import annotations

import numpy as np


def _sq_dist(points: np.ndarray, centroids: np.ndarray) -> np.ndarray:
    """Squared Euclidean (2-norm) distances, shape (n_points, k)."""
    diff = points[:, None, :] - centroids[None, :, :]
    return np.einsum("nkd,nkd->nk", diff, diff)


def _kmeans_pp(points, k, rng):
    """k-means++ seeding: next centre chosen with probability ~ D(x)^2."""
    n = len(points)
    centroids = [points[rng.integers(n)]]
    for _ in range(1, k):
        d2 = np.min(_sq_dist(points, np.array(centroids)), axis=1)
        total = d2.sum()
        if total <= 0:
            centroids.append(points[rng.integers(n)])
        else:
            centroids.append(points[rng.choice(n, p=d2 / total)])
    return np.array(centroids, dtype=np.float64)


def kmeans(points, k=2, n_init=5, max_iter=100, tol=1e-10, seed=0):
    """Cluster ``points`` (n, dim) into k groups.

    Minimises the within-cluster sum of squared 2-norms. Several seeded
    restarts are run and the lowest-inertia solution is kept.
    Returns dict(centroids, labels, inertia, iterations).
    """
    pts = np.asarray(points, dtype=np.float64)
    if pts.ndim == 1:
        pts = pts[:, None]
    if len(pts) < k:
        raise ValueError("fewer points than clusters")
    rng = np.random.default_rng(seed)
    best = None
    for _ in range(n_init):
        cent = _kmeans_pp(pts, k, rng)
        for it in range(1, max_iter + 1):
            labels = np.argmin(_sq_dist(pts, cent), axis=1)
            new = np.array([
                pts[labels == j].mean(axis=0) if np.any(labels == j) else cent[j]
                for j in range(k)
            ])
            shift = np.max(np.linalg.norm(new - cent, axis=1))
            cent = new
            if shift <= tol:
                break
        labels = np.argmin(_sq_dist(pts, cent), axis=1)
        inertia = float(np.sum((pts - cent[labels]) ** 2))
        if best is None or inertia < best["inertia"]:
            best = {"centroids": cent, "labels": labels, "inertia": inertia, "iterations": it}
    return best
