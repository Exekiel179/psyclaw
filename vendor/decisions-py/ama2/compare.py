"""Compare a variant run's numbers with the baseline run's.

A "result point" is any written p value (found by its key name). Its
conclusion is (p < alpha, sign of the effect next to it). A variant changes a
point when significance flips, or when both are significant with opposite
signs. Points whose p differs between two identical baseline runs (random
seeds, imputation, bootstrap) are marked unstable and never counted.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field

P_KEY = re.compile(
    r"^(p|pval|pvalue|p_value|p\.value|p-value|p_val|p_unc|p-unc|p_adj|p\.adj|p_corr|p_fdr|p_holm|p_bonf\w*|pr\(>.*\)|sig\.?)$"
    r"|^p_|_p$",
    re.IGNORECASE,
)
DIFF_KEYS = ["t", "z", "statistic", "stat", "estimate", "est", "b", "beta", "coef", "coefficient", "mean_diff",
             "diff", "difference", "r", "rho", "d", "cohen_d", "hedges_g", "g", "log_or", "logor", "slope"]
RATIO_KEYS = ["or", "odds_ratio", "irr", "rr", "hr", "exp_b", "ratio"]


def _isnum(v: object) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def result_points(values: dict[str, object]) -> list[str]:
    out = []
    for path, v in values.items():
        key = path.rsplit("/", 1)[-1]
        if P_KEY.search(key) and _isnum(v) and 0.0 <= float(v) <= 1.0:
            out.append(path)
    return out


def effect_sign(values: dict[str, object], p_path: str) -> int:
    parent = p_path.rsplit("/", 1)[0]
    lower = {k.rsplit("/", 1)[-1].lower(): k for k in values if k.rsplit("/", 1)[0] == parent}
    for key in DIFF_KEYS:
        if key in lower and _isnum(values[lower[key]]):
            x = float(values[lower[key]])
            return (x > 0) - (x < 0)
    for key in RATIO_KEYS:
        if key in lower and _isnum(values[lower[key]]):
            x = float(values[lower[key]])
            return (x > 1) - (x < 1)
    return 0


@dataclass
class PointChange:
    path: str
    p0: float
    p1: float | None
    sign0: int
    sign1: int
    kind: str  # "sig_flip" | "sign_flip"


@dataclass
class Comparison:
    changes: list[PointChange] = field(default_factory=list)  # conclusion changes only
    n_points: int = 0
    n_numbers_moved: int = 0
    max_logp_shift: float = 0.0
    n_gone: int = 0
    n_at_alpha: int = 0  # significance "flips" where one p equals alpha exactly (printed, e.g. "p = .050"): not counted
    n_relabel: int = 0  # "flips" that are the same p values moved to other labels (e.g. reference level swapped): not counted


def unstable_points(a: dict[str, object], b: dict[str, object], points: list[str]) -> set[str]:
    out = set()
    for path in points:
        x, y = a.get(path), b.get(path)
        if not (_isnum(x) and _isnum(y)) or abs(float(x) - float(y)) > 1e-9:
            out.add(path)
    return out


def compare(base: dict[str, object], var: dict[str, object], points: list[str], alpha: float,
            skip: set[str]) -> Comparison:
    cmp = Comparison(n_points=len(points))
    base_ps = [float(base[q]) for q in points if _isnum(base.get(q))]
    var_ps = [float(var[q]) for q in points if _isnum(var.get(q))]

    def _among(x: float, xs: list[float]) -> bool:
        return any(abs(x - y) <= 1e-9 * max(1.0, abs(y)) for y in xs)
    for k, v in base.items():
        w = var.get(k)
        if _isnum(v) and (not _isnum(w) or abs(float(v) - float(w)) > 1e-9 * max(1.0, abs(float(v)))):
            cmp.n_numbers_moved += 1
    for path in points:
        if path in skip:
            continue
        p0 = float(base[path])
        s0 = effect_sign(base, path)
        w = var.get(path)
        if not _isnum(w):
            cmp.n_gone += 1  # the point itself was removed (e.g. its term dropped): not a conclusion change
            continue
        p1 = float(w)
        s1 = effect_sign(var, path)
        shift = abs(math.log10(max(p1, 1e-300)) - math.log10(max(p0, 1e-300)))
        cmp.max_logp_shift = max(cmp.max_logp_shift, shift)
        sig0, sig1 = p0 < alpha, p1 < alpha
        if sig0 != sig1:
            if abs(p0 - alpha) < 1e-12 or abs(p1 - alpha) < 1e-12:
                # a p read from printed text with few decimals that equals alpha ("p = .050") may lie on either
                # side of it; computed p values are never exactly alpha, so this is a rounding artefact
                cmp.n_at_alpha += 1
                continue
            if _among(p1, base_ps) and _among(p0, var_ps):
                # the new p was already printed elsewhere and the old p is still printed elsewhere: the same
                # contrasts under other labels (a reference level swapped while the print labels stayed fixed)
                cmp.n_relabel += 1
                continue
            cmp.changes.append(PointChange(path, p0, p1, s0, s1, "sig_flip"))
        elif sig0 and sig1 and s0 and s1 and s0 != s1 and abs(p1 - p0) > 1e-6 * p0:
            # the same p with the sign reversed is the same estimate under a reversed coding (for example
            # the reference level swapped), not a different conclusion
            cmp.changes.append(PointChange(path, p0, p1, s0, s1, "sign_flip"))
    return cmp


def reported_points(values: dict[str, object], points: list[str], texts: list[str]) -> list[str]:
    """Points whose p value, written to three decimals, appears in the report text.

    A mechanical way to keep the results the analysis actually reported as
    findings (rather than every covariate or balance test it wrote out).
    """
    blob = "\n".join(texts)
    found = set(re.findall(r"(?<![0-9])0?(\.[0-9]{3})(?![0-9])", blob))
    out = []
    for path in points:
        x = float(values[path])
        if x >= 0.001 and f"{x:.3f}"[1:] in found:
            out.append(path)
    return out
