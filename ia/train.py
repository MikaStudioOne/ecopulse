#!/usr/bin/env python3
"""Entraîne les modèles IA d'EcoPulse (CO₂ pays + prix carburants) avec NumPy.

- CO₂ : réseau 13 → H → 1 (tanh), ensemble de 5 réseaux, taille choisie sur la validation.
- Carburants : régression linéaire 8 coefficients (6 variations + écart + intercept).
- Écrit ia/metrics.json, ia/model_export.json, ia/comparison20.json,
  et copie le modèle dans app/src/data/model.json.
"""
from __future__ import annotations

import csv
import json
import math
import shutil
import time
from multiprocessing import get_context
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "ia" / "data"
RAW = ROOT / "ia" / "raw"
APP_DATA = ROOT / "app" / "src" / "data"

FEATURE_CLIP = 0.5
TARGET_CLIP = 0.25
EPOCHS = 600
LR = 0.008
SEEDS = 5
HIDDEN_GRID = [4, 8, 16, 32, 64, 128]
TRAIN_START_TARGET = 1975
TRAIN_END_TARGET = 2010
VAL_RANGE = (2011, 2015)
TEST_RANGE = (2016, 2025)


def load_panel() -> dict:
    path = DATA / "co2_panel.json"
    if path.exists():
        return json.loads(path.read_text())["countries"]
    # solution de secours : CSV brut
    countries: dict[str, dict] = {}
    with (ROOT / "data" / "backup" / "co2.csv").open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            code = (row.get("code") or "").strip()
            if len(code) != 3:
                continue
            try:
                y = int(row["year"])
                v = float(row["emissions_total_per_capita"])
            except (KeyError, ValueError):
                continue
            c = countries.setdefault(row["entity"], {"code": code, "values": {}})
            c["values"][str(y)] = round(v, 6)
    return dict(sorted(countries.items()))


def build_features(values: dict[int, float], t: int) -> tuple[np.ndarray, float, float] | None:
    """13 entrées pour prédire t+5 depuis t. Retourne (features, niveau actuel, réel)."""
    if t + 5 not in values or t not in values:
        return None
    if values[t] < 0.05 or values[t + 5] < 0.05:
        return None
    if any((t - k) not in values for k in range(0, 11)):
        return None
    series = [values[t - k] for k in range(10, -1, -1)]
    if any(v <= 0 for v in series):
        return None
    g = []
    for i in range(1, 11):
        raw = (series[i] - series[i - 1]) / series[i - 1]
        g.append(float(np.clip(raw, -FEATURE_CLIP, FEATURE_CLIP)))
    cur = values[t]
    feat = np.array(g + [cur, float(np.mean(g)), float(np.mean(g[-3:]))], dtype=np.float64)
    return feat, float(cur), float(values[t + 5])


def build_rows(panel: dict) -> list[dict]:
    rows = []
    for name, entry in panel.items():
        values = {int(y): float(v) for y, v in entry["values"].items()}
        for target in range(1955, 2026):
            t = target - 5
            built = build_features(values, t)
            if built is None:
                continue
            feat, cur, act = built
            rows.append({
                "name": name,
                "code": entry.get("code", ""),
                "target": target,
                "t": t,
                "feat": feat,
                "cur": cur,
                "act": act,
                "y": (act - cur) / cur,
            })
    return rows


def make_stats(X: np.ndarray, Y: np.ndarray) -> dict:
    center = np.median(X, axis=0)
    q75 = np.percentile(X, 75, axis=0)
    q25 = np.percentile(X, 25, axis=0)
    scale = q75 - q25
    scale = np.where(scale < 1e-9, 1.0, scale)
    return {
        "center": center.tolist(),
        "scale": scale.tolist(),
        "yMean": float(np.mean(Y)),
        "yStd": float(np.std(Y)) if np.std(Y) > 1e-12 else 1.0,
    }


def standardize(X: np.ndarray, stats: dict) -> np.ndarray:
    return (X - np.array(stats["center"])) / np.array(stats["scale"])


def train_ensemble(X: np.ndarray, Y: np.ndarray, hidden: int, stats: dict, seeds: int = SEEDS) -> list[dict]:
    Xn = standardize(X, stats)
    yn = (Y - stats["yMean"]) / stats["yStd"]
    members = []
    n = len(Xn)
    for seed in range(seeds):
        rng = np.random.default_rng(seed + 1)
        W1 = rng.normal(0, math.sqrt(2 / (13 + hidden)), (13, hidden))
        b1 = np.zeros(hidden)
        W2 = rng.normal(0, math.sqrt(2 / (hidden + 1)), (hidden, 1)) * 0.5
        b2 = np.zeros(1)
        params = [W1, b1, W2, b2]
        m = [np.zeros_like(p) for p in params]
        v = [np.zeros_like(p) for p in params]
        for ep in range(1, EPOCHS + 1):
            H = np.tanh(Xn @ W1 + b1)
            out = H @ W2 + b2
            err = out - yn[:, None]
            d = (2.0 / n) * err
            gW2 = H.T @ d
            gb2 = d.sum(0)
            dH = d @ W2.T * (1 - H * H)
            gW1 = Xn.T @ dH
            gb1 = dH.sum(0)
            for i, (p, g) in enumerate(zip(params, [gW1, gb1, gW2, gb2])):
                m[i] = 0.9 * m[i] + 0.1 * g
                v[i] = 0.999 * v[i] + 0.001 * (g * g)
                p -= LR * (m[i] / (1 - 0.9 ** ep)) / (np.sqrt(v[i] / (1 - 0.999 ** ep)) + 1e-8)
        members.append({
            "W1": np.asarray(W1).tolist(),
            "b1": np.asarray(b1).tolist(),
            "W2": np.asarray(W2).reshape(-1).tolist(),
            "b2": float(b2[0]),
        })
    return members


def timed_ensemble(X: np.ndarray, Y: np.ndarray, hidden: int, stats: dict) -> tuple[list[dict], float]:
    start = time.time()
    return train_ensemble(X, Y, hidden, stats), round(time.time() - start, 1)


def ensemble_predict(members: list[dict], X: np.ndarray, stats: dict) -> tuple[np.ndarray, np.ndarray]:
    """Retourne (moyenne des variations relatives, écart-type entre réseaux)."""
    Xn = standardize(X, stats)
    preds = []
    for m in members:
        W1 = np.array(m["W1"])
        b1 = np.array(m["b1"])
        W2 = np.array(m["W2"]).reshape(-1, 1)
        b2 = np.array([m["b2"]])
        H = np.tanh(Xn @ W1 + b1)
        yn = (H @ W2 + b2)[:, 0]
        preds.append(yn * stats["yStd"] + stats["yMean"])
    arr = np.array(preds).T
    return arr.mean(1), arr.std(1)


def split_rows(rows: list[dict], lo: int, hi: int) -> list[dict]:
    return [r for r in rows if lo <= r["target"] <= hi]


def arrays(d: list[dict]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    return (
        np.array([r["feat"] for r in d]),
        np.array([r["cur"] for r in d]),
        np.array([r["act"] for r in d]),
        np.clip(np.array([r["y"] for r in d]), -TARGET_CLIP, TARGET_CLIP),
    )


def gain_pct(pred: np.ndarray, cur: np.ndarray, act: np.ndarray) -> tuple[float, float, float, float]:
    mae = float(np.mean(np.abs(pred - act)))
    mae_pers = float(np.mean(np.abs(cur - act)))
    return mae, mae_pers, (mae - mae_pers) / mae_pers * 100.0, float(np.mean(np.abs(pred - act) <= np.abs(cur - act)))


def main() -> None:
    t0 = time.time()
    panel = load_panel()
    rows = build_rows(panel)
    train = split_rows(rows, TRAIN_START_TARGET, TRAIN_END_TARGET)
    val = split_rows(rows, *VAL_RANGE)
    test = split_rows(rows, *TEST_RANGE)
    print(f"Exemples : train {len(train)}, validation {len(val)}, test {len(test)}")

    Xtr, Ctr, Atr, Ytr = arrays(train)
    Xva, Cva, Ava, Yva = arrays(val)
    Xte, Cte, Ate, Yte = arrays(test)
    stats = make_stats(Xtr, Ytr)

    # Table des tailles : sélection sur la validation uniquement.
    table = []
    best = None
    # Une taille par processus : même résultat, sans attendre chaque taille l'une après l'autre.
    with get_context("fork").Pool(min(4, len(HIDDEN_GRID))) as pool:
        trained = pool.starmap(timed_ensemble, [(Xtr, Ytr, h, stats) for h in reversed(HIDDEN_GRID)], chunksize=1)
    for hidden, (members, seconds) in zip(HIDDEN_GRID, reversed(trained)):
        pva, std_va = ensemble_predict(members, Xva, stats)
        pred_va = Cva * (1 + pva)
        mae_va, pers_va, g_va, _ = gain_pct(pred_va, Cva, Ava)
        pte, std_te = ensemble_predict(members, Xte, stats)
        pred_te = Cte * (1 + pte)
        mae_te, pers_te, g_te, _ = gain_pct(pred_te, Cte, Ate)
        params = 13 * hidden + hidden + hidden + 1
        row = {
            "hidden": hidden,
            "params_per_net": params,
            "params_ensemble": params * SEEDS,
            "val_mae": round(mae_va, 4),
            "val_gain_pct": round(g_va, 2),
            "test_mae": round(mae_te, 4),
            "test_gain_pct": round(g_te, 2),
            "seconds": seconds,
        }
        table.append(row)
        print(f"  H={hidden:3d} val {g_va:+.1f}% test {g_te:+.1f}% ({row['seconds']}s)", flush=True)
        if best is None or g_va < best[0]:
            best = (g_va, hidden, members)

    assert best is not None
    chosen_hidden = best[1]
    proof_members = best[2]
    pva, std_va = ensemble_predict(proof_members, Xva, stats)
    pred_va = Cva * (1 + pva)
    mae_va, pers_va, g_va, _ = gain_pct(pred_va, Cva, Ava)
    pte, std_te = ensemble_predict(proof_members, Xte, stats)
    pred_te = Cte * (1 + pte)
    mae_te, pers_te, g_te, _ = gain_pct(pred_te, Cte, Ate)
    print(f"Taille choisie sur validation : {chosen_hidden} neurones (val {g_va:+.2f}%, test {g_te:+.2f}%)")

    # Fourchette relative : un pays à 0,5 t et un pays à 30 t n'ont pas la même erreur en tonnes.
    rel = float(np.quantile(np.abs(Ava - pred_va) / pred_va, 0.80))
    inside_te = np.abs(Ate - pred_te) <= rel * pred_te
    coverage_test = float(np.mean(inside_te))
    coverage_val = float(np.mean(np.abs(Ava - pred_va) <= rel * pred_va))
    coverage_by_level = {
        f"{lo}-{hi} t": round(float(np.mean(inside_te[(Cte >= lo) & (Cte < hi)])), 3)
        for lo, hi in ((0, 1), (1, 3), (3, 6), (6, 12), (12, 100))
    }
    print(f"Fourchette : ±{rel*100:.1f} %, couverture val {coverage_val*100:.1f}% test {coverage_test*100:.1f}% {coverage_by_level}")

    # Repère le plus dur à battre : la même baisse pour tous les pays, choisie sur la validation.
    grid = np.arange(-0.20, 0.2001, 0.005)
    const = float(min(grid, key=lambda c: np.mean(np.abs(Cva * (1 + c) - Ava))))
    err_const = np.abs(Cte * (1 + const) - Ate)
    _, _, const_g_va, _ = gain_pct(Cva * (1 + const), Cva, Ava)
    _, _, const_g_te, _ = gain_pct(Cte * (1 + const), Cte, Ate)
    err_net = np.abs(pred_te - Ate)
    names = np.array([r["name"] for r in test])
    uniq = np.unique(names)
    s_net = np.array([err_net[names == u].sum() for u in uniq])
    s_const = np.array([err_const[names == u].sum() for u in uniq])
    rng = np.random.default_rng(0)
    draws = [rng.integers(0, len(uniq), len(uniq)) for _ in range(4000)]
    ci_const = np.percentile([(s_net[i].sum() / s_const[i].sum() - 1) * 100 for i in draws], [2.5, 97.5])
    net_vs_const = float((err_net.mean() / err_const.mean() - 1) * 100)
    print(f"Règle simple {const*100:+.1f} % partout : test {const_g_te:+.1f}% ; réseau contre règle {net_vs_const:+.1f}% IC95 {ci_const}")

    # Modèle final : réentraîné sur 1975–2025.
    final_rows = split_rows(rows, TRAIN_START_TARGET, 2025)
    Xf, Cf, Af, Yf = arrays(final_rows)
    final_stats = make_stats(Xf, Yf)
    final_members = train_ensemble(Xf, Yf, chosen_hidden, final_stats)
    print(f"Modèle final : {len(final_rows)} exemples, H={chosen_hidden}")

    # Repères : régression linéaire et tendance.
    # Entrées bornées à ±5 : sans cela, quelques valeurs extrêmes faussent la régression.
    Xtr_n = np.clip(standardize(Xtr, stats), -5, 5)
    Xva_n = np.clip(standardize(Xva, stats), -5, 5)
    Xte_n = np.clip(standardize(Xte, stats), -5, 5)
    Xlin = np.c_[np.ones(len(Xtr_n)), Xtr_n]
    beta = np.linalg.lstsq(Xlin, Ytr, rcond=None)[0]
    lin_va = Cva * (1 + np.c_[np.ones(len(Xva_n)), Xva_n] @ beta)
    lin_te = Cte * (1 + np.c_[np.ones(len(Xte_n)), Xte_n] @ beta)
    _, _, lin_g_va, _ = gain_pct(lin_va, Cva, Ava)
    _, _, lin_g_te, _ = gain_pct(lin_te, Cte, Ate)

    def trend_pred(d: list[dict]) -> np.ndarray:
        out = []
        for r in d:
            m3 = float(np.mean(r["feat"][7:10]))  # 3 dernières variations (clippées)
            out.append(r["cur"] * ((1 + m3) ** 5))
        return np.array(out)

    _, _, trend_g_va, _ = gain_pct(trend_pred(val), Cva, Ava)
    _, _, trend_g_te, _ = gain_pct(trend_pred(test), Cte, Ate)

    # Carburants : régression 8 coefficients, test = 52 dernières semaines.
    fuel = json.loads((DATA / "fuel_weekly.json").read_text())
    fuel_models = {}
    for key in ("e10", "gazole"):
        series = [w[key] for w in fuel["weeks"]]
        X, Y = [], []
        for i in range(6, len(series) - 1):
            diffs = [(series[i - k] - series[i - k - 1]) * 100 for k in range(6)]
            dev = (series[i] - float(np.mean(series[i - 5:i + 1]))) * 100
            X.append(diffs + [dev, 1.0])
            Y.append((series[i + 1] - series[i]) * 100)
        X = np.array(X)
        Y = np.array(Y)
        n_test = 52
        beta_f = np.linalg.lstsq(X[:-n_test], Y[:-n_test], rcond=None)[0]
        pred_f = X[-n_test:] @ beta_f
        mae_f = float(np.mean(np.abs(pred_f - Y[-n_test:])))
        mae_pers_f = float(np.mean(np.abs(Y[-n_test:])))
        # prévision semaine suivante depuis la dernière semaine observée
        i = len(series) - 1
        last_x = [(series[i - k] - series[i - k - 1]) * 100 for k in range(6)]
        last_dev = (series[i] - float(np.mean(series[i - 5:i + 1]))) * 100
        next_delta = float(np.array(last_x + [last_dev, 1.0]) @ beta_f)
        fuel_models[key] = {
            "coef": [round(float(x), 6) for x in beta_f],
            "mae_cents": round(mae_f, 3),
            "persistence_mae_cents": round(mae_pers_f, 3),
            "gain_pct": round((mae_f - mae_pers_f) / mae_pers_f * 100, 2),
            "test_weeks": n_test,
            "last_week": fuel["weeks"][-1]["week"],
            "last_price": series[-1],
            "next_change_cents": round(next_delta, 2),
            "direction": "up" if next_delta > 0 else "down",
        }
        print(f"Carburant {key}: MAE {mae_f:.2f} c vs persistance {mae_pers_f:.2f} c ({fuel_models[key]['gain_pct']:+.1f}%)")

    # Prédictions 2025 (modèle preuve) et 2030 (modèle final) pour France, Allemagne, USA.
    def predict_country(country: str, feature_year: int, members: list[dict], st: dict) -> dict | None:
        values = {int(y): float(v) for y, v in panel[country]["values"].items()}
        # fabrique les features sans exiger l'année cible
        if any((feature_year - k) not in values for k in range(0, 11)):
            return None
        series = [values[feature_year - k] for k in range(10, -1, -1)]
        if any(v <= 0 for v in series):
            return None
        g = [float(np.clip((series[i] - series[i - 1]) / series[i - 1], -FEATURE_CLIP, FEATURE_CLIP)) for i in range(1, 11)]
        cur = values[feature_year]
        feat = np.array(g + [cur, float(np.mean(g)), float(np.mean(g[-3:]))])
        p_arr, _ = ensemble_predict(members, feat[None, :], st)
        level = float(cur * (1 + p_arr[0]))
        half = rel * level
        return {
            "country": country,
            "feature_year": feature_year,
            "current": cur,
            "predicted": level,
            "low": level - half,
            "high": level + half,
        }

    def rounded(obj: dict | None) -> dict | None:
        if obj is None:
            return None
        out = dict(obj)
        for key in ("current", "predicted", "low", "high"):
            if key in out:
                out[key] = round(out[key], 3)
        return out

    examples = {}
    for country in ("France", "Germany", "United States"):
        examples[country] = {
            "proof_2025": rounded(predict_country(country, 2020, proof_members, stats)),
            "final_2030": rounded(predict_country(country, 2025, final_members, final_stats)),
            "actual_2025": panel[country]["values"].get("2025"),
        }
        print(country, examples[country])

    # 20 pays très différents pour le test d'équivalence Python/TS.
    wanted = [
        "France", "Germany", "United States", "China", "India", "Brazil", "Japan", "United Kingdom",
        "Italy", "Spain", "Canada", "Australia", "Mexico", "Indonesia", "Nigeria", "South Africa",
        "Poland", "Sweden", "Chile", "Egypt",
    ]
    comparison = []
    for country in wanted:
        if country not in panel:
            continue
        # choisit une année de features disponible (2025 pour le modèle final, 2020 pour la preuve)
        for which, fy, members, st in (("proof", 2020, proof_members, stats), ("final", 2025, final_members, final_stats)):
            res = predict_country(country, fy, members, st)
            if res is None:
                continue
            comparison.append({
                "country": country,
                "model": which,
                "feature_year": fy,
                "current": res["current"],
                "predicted": res["predicted"],
                "low": res["low"],
                "high": res["high"],
            })

    # Export du modèle pour l'app.
    def export_members(members: list[dict], st: dict) -> dict:
        return {
            "hidden": chosen_hidden,
            "seeds": SEEDS,
            "paramsPerNet": 13 * chosen_hidden + chosen_hidden + chosen_hidden + 1,
            "paramsTotal": (13 * chosen_hidden + chosen_hidden + chosen_hidden + 1) * SEEDS,
            "stats": st,
            "members": members,
        }

    model_export = {
        "version": 1,
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "architecture": {"inputs": 13, "hidden": chosen_hidden, "outputs": 1, "activation": "tanh"},
        "featureSpec": {
            "inputs": "10 dernières variations annuelles relatives (bornées ±50 %), niveau actuel, moyenne 10 ans, moyenne 3 ans",
            "target": "variation relative du CO₂ par habitant 5 ans plus tard (bornée ±25 % à l'entraînement)",
            "clipFeature": FEATURE_CLIP,
            "clipTarget": TARGET_CLIP,
            "minLevel": 0.05,
            "standardization": "soustraction médiane, division écart interquartile",
        },
        "interval": {"relative": round(rel, 6)},
        "proof": export_members(proof_members, stats),
        "final": export_members(final_members, final_stats),
        "fuel": fuel_models,
    }

    metrics = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "Our World in Data, CO₂ par habitant (emissions_total_per_capita), 218 pays, 1750–2025",
        "samples": {
            "train": len(train),
            "validation": len(val),
            "test": len(test),
            "train_range": [TRAIN_START_TARGET, TRAIN_END_TARGET],
            "val_range": list(VAL_RANGE),
            "test_range": list(TEST_RANGE),
            "excluded_below": 0.05,
        },
        "protocol": {
            "features": 13,
            "hidden_grid": HIDDEN_GRID,
            "epochs": EPOCHS,
            "learning_rate": LR,
            "seeds": SEEDS,
            "activation": "tanh",
            "loss": "MSE",
            "target_clip": TARGET_CLIP,
            "feature_clip": FEATURE_CLIP,
            "selection": "taille choisie sur la validation (MAE vs persistance), pas sur le test",
        },
        "size_table": table,
        "chosen_hidden": chosen_hidden,
        "proof": {
            "val_mae": round(mae_va, 4),
            "val_persistence_mae": round(pers_va, 4),
            "val_gain_pct": round(g_va, 2),
            "test_mae": round(mae_te, 4),
            "test_persistence_mae": round(pers_te, 4),
            "test_gain_pct": round(g_te, 2),
            "interval_relative": round(rel, 4),
            "test_coverage_by_level": coverage_by_level,
            "val_coverage": round(coverage_val, 4),
            "test_coverage": round(coverage_test, 4),
        },
        "baselines": {
            "linear_regression_val_gain_pct": round(lin_g_va, 2),
            "linear_regression_test_gain_pct": round(lin_g_te, 2),
            "trend_val_gain_pct": round(trend_g_va, 2),
            "trend_test_gain_pct": round(trend_g_te, 2),
            "same_change_everywhere_pct": round(const * 100, 1),
            "same_change_val_gain_pct": round(const_g_va, 2),
            "same_change_test_gain_pct": round(const_g_te, 2),
            "network_vs_same_change_pct": round(net_vs_const, 2),
            "network_vs_same_change_ci95": [round(float(x), 1) for x in ci_const],
        },
        "examples": examples,
        "fuel": {
            "source": fuel["source"],
            "url": fuel["url"],
            "weeks": len(fuel["weeks"]),
            "range": [fuel["weeks"][0]["week"], fuel["weeks"][-1]["week"]],
            "models": fuel_models,
        },
        "equivalence_20_countries": len(comparison),
        "duration_seconds": round(time.time() - t0, 1),
    }

    (ROOT / "ia" / "metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False))
    (ROOT / "ia" / "model_export.json").write_text(json.dumps(model_export, ensure_ascii=False))
    (ROOT / "ia" / "comparison20.json").write_text(json.dumps(comparison, indent=2, ensure_ascii=False))
    APP_DATA.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / "ia" / "model_export.json", APP_DATA / "model.json")
    shutil.copy2(ROOT / "ia" / "metrics.json", APP_DATA / "metrics.json")
    print(f"Terminé en {metrics['duration_seconds']}s. Modèle exporté vers app/src/data/model.json")


if __name__ == "__main__":
    main()
