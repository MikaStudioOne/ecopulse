#!/usr/bin/env python3
"""Entraîne la prévision « vas-tu prendre la voiture ce jour-là ? » pour les 7 prochains jours.

Données : 383 voitures réelles (VED, voir ia/fetch_trips.py). Voitures séparées en
entraînement / validation / test : les chiffres du test viennent de conducteurs jamais vus.
Écrit : ia/trip_metrics.json, ia/trip_reference.json, app/src/data/trip_model.json
"""
from __future__ import annotations

import csv
import json
import math
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
# VED date ses trajets en UTC : l'heure la plus creuse tombe à 6 h UTC, soit la nuit à Ann Arbor.
TZ = ZoneInfo("America/Detroit")
US_HOLIDAYS = {date(*d).toordinal() for d in (
    (2017, 11, 23), (2017, 12, 25), (2018, 1, 1), (2018, 5, 28), (2018, 7, 4), (2018, 9, 3))}
MIN_DAYS_28 = 8   # conducteur actif : au moins 8 jours en voiture sur les 28 derniers
EWMA_DAYS = 84
TAUS = (4, 14, 40)
PERSONAL = {"days": 56, "lambdaScale": 10.0, "lambdaBias": 30.0}
FEATURES = ["same_weekday_8w", "same_weekday_4w", "same_day_type_28d", "rate_28d", "rate_7d",
            "ewma_4", "ewma_14", "ewma_40", "weekday_contrast", "last_same_weekday", "rest_day",
            "drove_last_day", "drove_last_day_h1", "drove_last_day_h2"]


def logit(q):
    q = np.clip(q, 0.02, 0.98)
    return np.log(q / (1 - q))


def sigmoid(z):
    return 1 / (1 + np.exp(-z))


def anchor(day: int, holiday: bool) -> int:
    """Un jour férié en semaine se compare aux dimanches, pas au même jour de semaine."""
    wd = date.fromordinal(day).weekday()
    return day + (6 - wd) if holiday and wd < 5 else day


def features(drove, rest, start: int, t: int, h: int, holiday: bool) -> list[float]:
    """Version de référence (un seul cas), recopiée dans app/src/ai/tripModel.ts."""
    a = anchor(start + t + h, holiday) - start
    r28 = float(np.mean(drove[t - 27:t + 1]))
    past = [float(drove[a - 7 * k]) if 0 <= a - 7 * k <= t else None for k in range(1, 9)]
    seen8 = [x for x in past if x is not None]
    seen4 = [x for x in past[:4] if x is not None]
    same = [drove[t - k] for k in range(28) if rest[t - k] == rest[t + h]]
    rates = [
        (sum(seen8) + 2 * r28) / (len(seen8) + 2),
        (sum(seen4) + 2 * r28) / (len(seen4) + 2),
        (sum(same) + 2 * r28) / (len(same) + 2),
        r28,
        (float(sum(drove[t - 6:t + 1])) + 2 * r28) / 9,
    ]
    for tau in TAUS:
        w = [math.exp(-k / tau) for k in range(min(EWMA_DAYS, t + 1))]
        rates.append(sum(wk * drove[t - k] for k, wk in enumerate(w)) / sum(w))
    contrast = sum(0.8 ** (k + 1) * (x - r28) for k, x in enumerate(past) if x is not None)
    last = float(drove[t])
    return [float(logit(r)) for r in rates] + [
        contrast, seen8[0] if seen8 else r28, float(rest[t + h]), last, last * (h == 1), last * (h == 2)]


def load_days() -> dict[int, set[int]]:
    cars: dict[int, set[int]] = {}
    origin = datetime(2017, 11, 1, tzinfo=timezone.utc)
    with (ROOT / "ia" / "data" / "ved_trips.csv").open() as f:
        for r in csv.DictReader(f):
            if float(r["km"]) < 0.3:
                continue
            local = (origin + timedelta(days=float(r["day"]) - 1)).astimezone(TZ)
            cars.setdefault(int(r["veh"]), set()).add(local.date().toordinal())
    return cars


def build(cars):
    """Tous les exemples (voiture, jour connu t, horizon h), version vectorisée de features()."""
    blocks = []
    for v, days in cars.items():
        a, b = min(days), max(days)
        n = b - a + 1
        dr = np.zeros(n)
        dr[[d - a for d in days]] = 1
        hol = np.array([d in US_HOLIDAYS for d in range(a, b + 1)])
        rest = np.array([date.fromordinal(d).weekday() >= 5 for d in range(a, b + 1)]) | hol
        anc = np.array([anchor(a + i, bool(hol[i])) - a for i in range(n)])
        cs = np.r_[0, np.cumsum(dr)]
        T = np.arange(27, n - 8)
        if len(T):
            T = T[cs[T + 1] - cs[T - 27] >= MIN_DAYS_28]
        if not len(T):
            continue
        r28 = (cs[T + 1] - cs[T - 27]) / 28
        r7 = (cs[T + 1] - cs[T - 6]) / 7
        ew = []
        for tau in TAUS:
            w = np.exp(-np.arange(min(EWMA_DAYS, n)) / tau)
            ew.append((np.convolve(dr, w)[:n] / np.convolve(np.ones(n), w)[:n])[T])
        for h in range(1, 8):
            d = T + h
            n8, c8, n4, c4, contrast = (np.zeros(len(T)) for _ in range(5))
            first = np.full(len(T), np.nan)
            for k in range(1, 9):
                i = anc[d] - 7 * k
                ok = (i >= 0) & (i <= T)
                x = np.where(ok, dr[np.clip(i, 0, n - 1)], 0)
                n8 += x
                c8 += ok
                contrast += 0.8 ** k * (x - r28) * ok
                first = np.where(np.isnan(first) & ok, x, first)
                if k <= 4:
                    n4 += x
                    c4 += ok
            nt, ct = np.zeros(len(T)), np.zeros(len(T))
            for k in range(28):
                m = rest[T - k] == rest[d]
                nt += dr[T - k] * m
                ct += m
            s8 = (n8 + 2 * r28) / (c8 + 2)
            last = dr[T]
            blocks.append(np.c_[
                logit(s8), logit((n4 + 2 * r28) / (c4 + 2)), logit((nt + 2 * r28) / (ct + 2)),
                logit(r28), logit((r7 * 7 + 2 * r28) / 9), *(logit(e) for e in ew),
                contrast, np.where(np.isnan(first), r28, first), rest[d], last, last * (h == 1), last * (h == 2),
                dr[d], np.full(len(T), v), T, np.full(len(T), h), s8, r28, r7])
    A = np.concatenate(blocks)
    k = len(FEATURES)
    return A[:, :k], A[:, k], *(A[:, k + 1 + i] for i in range(6))


def fit_logistic(X, y, l2):
    w = np.zeros(X.shape[1])
    pen = np.eye(len(w)) * l2 * len(y)
    pen[0, 0] = 0
    for _ in range(12):
        p = sigmoid(X @ w)
        w += np.linalg.solve((X * (p * (1 - p))[:, None]).T @ X + pen, X.T @ (y - p) - pen @ w)
    return w


def fit_network(X, y, hidden, epochs=250):
    """Petit réseau tanh, seulement pour vérifier s'il ferait mieux que la régression."""
    X, y = X.astype(np.float32), y.astype(np.float32)
    rng = np.random.default_rng(1)
    P = [rng.normal(0, X.shape[1] ** -0.5, (X.shape[1], hidden)).astype(np.float32),
         rng.normal(0, 0.1, hidden).astype(np.float32), np.zeros(X.shape[1], np.float32)]
    m, u = [np.zeros_like(p) for p in P], [np.zeros_like(p) for p in P]
    for ep in range(1, epochs + 1):
        H = np.tanh(X @ P[0])
        e = (sigmoid(H @ P[1] + X @ P[2]) - y) / len(y)
        g = [X.T @ (np.outer(e, P[1]) * (1 - H * H)), H.T @ e + 1e-3 * P[1], X.T @ e]
        for i in range(3):
            m[i] = 0.9 * m[i] + 0.1 * g[i]
            u[i] = 0.999 * u[i] + 0.001 * g[i] ** 2
            P[i] -= 0.02 * (m[i] / (1 - 0.9 ** ep)) / (np.sqrt(u[i] / (1 - 0.999 ** ep)) + 1e-8)
    return lambda Z: sigmoid(np.tanh(Z @ P[0]) @ P[1] + Z @ P[2])


def personal_fit(z, y):
    """Ajuste échelle et décalage aux jours récents de la personne, avec un a priori fort."""
    a, b = 1.0, 0.0
    la, lb = PERSONAL["lambdaScale"], PERSONAL["lambdaBias"]
    for _ in range(6):
        p = sigmoid(a * z + b)
        w = p * (1 - p)
        ga, gb = ((p - y) * z).sum() + la * (a - 1), (p - y).sum() + lb * b
        haa, hab, hbb = (w * z * z).sum() + la, (w * z).sum(), w.sum() + lb
        det = haa * hbb - hab ** 2
        a, b = a - (hbb * ga - hab * gb) / det, b - (haa * gb - hab * ga) / det
    return a, b


def personalise(z, y, car, t, h, mask):
    out = np.full(len(z), np.nan)
    for v in np.unique(car[mask]):
        m = np.flatnonzero(car == v)
        one = m[h[m] == 1]
        day = t[one] + 1
        for now in np.unique(t[m]):
            q = (day <= now) & (day > now - PERSONAL["days"])
            a, b = personal_fit(z[one][q], y[one][q])
            i = m[t[m] == now]
            out[i] = sigmoid(a * z[i] + b)
    return out


def main() -> None:
    cars = load_days()
    X, y, car, t, h, s8, r28, r7 = build(cars)
    ids = sorted(cars)
    order = np.random.default_rng(42).permutation(len(ids))
    split = {ids[p]: (0 if i < 0.6 * len(ids) else 1 if i < 0.8 * len(ids) else 2) for i, p in enumerate(order)}
    G = np.array([split[int(v)] for v in car])
    tr, va, te = G == 0, G == 1, G == 2
    mean, std = X[tr].mean(0), X[tr].std(0)
    Z = np.c_[np.ones(len(X)), (X - mean) / std]

    def logloss(p, m):
        p = np.clip(p[m], 1e-3, 0.999)
        return float(-(y[m] * np.log(p) + (1 - y[m]) * np.log(1 - p)).mean())

    fits = {l2: fit_logistic(Z[tr], y[tr], l2) for l2 in (1e-4, 1e-3, 1e-2, 1e-1)}
    l2 = min(fits, key=lambda k: logloss(sigmoid(Z @ fits[k]), va))
    w = fits[l2]
    z = Z @ w
    p0 = sigmoid(z)
    p = personalise(z, y, car, t, h, va | te)
    nets = {H: round(logloss(fit_network(Z[tr], y[tr], H)(Z), va), 4) for H in (8, 16)}

    def weekly(m):
        """Jours en voiture sur les 7 jours suivants : erreur par (voiture, jour)."""
        key = car[m] * 1000 + t[m]
        o = np.argsort(key, kind="stable")
        _, i = np.unique(key[o], return_index=True)
        real = np.add.reduceat(y[m][o], i)
        err = {n: np.abs(np.add.reduceat(q[m][o], i) - real) for n, q in {
            "model": p, "model_without_personal": p0, "same_weekday_habit": s8, "average_28d": r28,
            "same_as_last_week": r7}.items()}
        return err, car[m][o][i], real

    out = {}
    for name, m in (("validation", va), ("test", te)):
        err, who, real = weekly(m)
        out[name] = {
            "cars": len(set(car[m])), "examples": int(m.sum()), "drive_rate": round(float(y[m].mean()), 4),
            "logloss": {"model": round(logloss(p, m), 4), "model_without_personal": round(logloss(p0, m), 4),
                        "same_weekday_habit": round(logloss(s8, m), 4), "average_28d": round(logloss(r28, m), 4)},
            "accuracy": {"model": round(float(((p[m] > .5) == y[m]).mean()), 4),
                         "same_weekday_habit": round(float(((s8[m] > .5) == y[m]).mean()), 4),
                         "always_no": round(float((y[m] == 0).mean()), 4)},
            "weekly_days_mae": {n: round(float(e.mean()), 4) for n, e in err.items()},
        }
    base = out["test"]["weekly_days_mae"]
    out["test"]["weekly_gain_pct"] = {n: round((base["model"] / base[n] - 1) * 100, 1)
                                      for n in ("same_as_last_week", "average_28d", "same_weekday_habit")}
    # Incertitude : on retire des voitures entières au hasard.
    u = np.unique(who)
    sums = {n: np.array([err[n][who == v].sum() for v in u]) for n in err}
    rng = np.random.default_rng(0)
    pick = [rng.integers(0, len(u), len(u)) for _ in range(4000)]
    out["test"]["weekly_gain_ci95"] = {
        n: [round(float(q), 1) for q in np.percentile(
            [(sums["model"][i].sum() / sums[n][i].sum() - 1) * 100 for i in pick], [2.5, 97.5])]
        for n in ("same_as_last_week", "average_28d", "same_weekday_habit")}
    bins = np.clip((p[te] * 5).astype(int), 0, 4)
    out["test"]["calibration"] = [
        {"predicted": round(float(p[te][bins == k].mean()), 3), "observed": round(float(y[te][bins == k].mean()), 3),
         "n": int((bins == k).sum())} for k in range(5) if (bins == k).sum() >= 50]

    metrics = {
        "source": "Vehicle Energy Dataset (Oh, LeBlanc, Peng 2020), Ann Arbor, nov. 2017 – nov. 2018, Apache 2.0",
        "url": "https://github.com/gsoh/VED",
        "task": "Le conducteur prendra-t-il sa voiture ce jour-là (1 à 7 jours à l'avance) ?",
        "split": "par voiture (60 / 20 / 20), conducteurs du test jamais vus",
        "active_driver_rule": f"au moins {MIN_DAYS_28} jours en voiture sur les 28 derniers",
        "train_cars": len(set(car[tr])), "train_examples": int(tr.sum()),
        "model": "régression logistique", "inputs": len(FEATURES), "l2": l2,
        "networks_validation_logloss": nets, "personal": PERSONAL, **out,
        "limits": [
            "Une seule ville américaine ; VED ne garde que les trajets dans la ville, donc des jours en voiture manquent.",
            "La distance n'est pas prédite : l'app utilise les distances de la personne.",
        ],
    }
    (ROOT / "ia" / "trip_metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False))
    t_out = out["test"]
    (ROOT / "app" / "src" / "data" / "trip_model.json").write_text(json.dumps({
        "features": FEATURES, "mean": mean.tolist(), "std": std.tolist(), "bias": float(w[0]),
        "weights": w[1:].tolist(), "personal": PERSONAL,
        "metrics": {"trainCars": metrics["train_cars"], "testCars": t_out["cars"],
                    "weeklyMae": t_out["weekly_days_mae"]["model"],
                    "lastWeekMae": t_out["weekly_days_mae"]["same_as_last_week"],
                    "gainVsLastWeekPct": t_out["weekly_gain_pct"]["same_as_last_week"],
                    "gainVsHabitPct": t_out["weekly_gain_pct"]["same_weekday_habit"]},
    }))

    # Cas de référence pour vérifier que l'app calcule la même chose que Python.
    refs, worst = [], 0.0
    pos = {(int(c), int(a), int(b)): i for i, (c, a, b) in enumerate(zip(car, t, h))}
    for v in [v for v in ids if split[v] == 2 and max(cars[v]) - min(cars[v]) > 200][:10]:
        a = min(cars[v])
        n = max(cars[v]) - a + 1
        known = sorted({k[1] for k in pos if k[0] == v})
        if not known:
            continue
        now = known[len(known) // 2]
        drove = [int(a + i in cars[v]) for i in range(n)]
        hol = [a + i in US_HOLIDAYS for i in range(n)]
        rest = [date.fromordinal(a + i).weekday() >= 5 or hol[i] for i in range(n)]
        for hh in range(1, 8):
            i = pos[(v, now, hh)]
            worst = max(worst, float(np.abs(np.array(features(drove, rest, a, now, hh, hol[now + hh])) - X[i]).max()))
        refs.append({"start": date.fromordinal(a).isoformat(), "drove": drove[:now + 1],
                     "holidays": [date.fromordinal(a + i).isoformat() for i in range(now + 8) if hol[i]],
                     "raw": [float(p0[pos[(v, now, hh)]]) for hh in range(1, 8)]})
    assert worst < 1e-9, f"version vectorisée différente de la référence ({worst})"
    (ROOT / "ia" / "trip_reference.json").write_text(json.dumps(refs))
    print(json.dumps({k: metrics[k] for k in ("train_cars", "l2", "networks_validation_logloss", "validation", "test")}, indent=1))


if __name__ == "__main__":
    main()
