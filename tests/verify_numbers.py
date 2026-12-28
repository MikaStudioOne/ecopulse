#!/usr/bin/env python3
"""Vérification indépendante des chiffres publiés (modèle, carburants, exemple §4)."""
import json, math, statistics, datetime
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
model = json.loads((ROOT / 'ia' / 'model_export.json').read_text())
metrics = json.loads((ROOT / 'ia' / 'metrics.json').read_text())
panel = json.loads((ROOT / 'ia' / 'data' / 'co2_panel.json').read_text())['countries']
fuel = json.loads((ROOT / 'ia' / 'data' / 'fuel_weekly.json').read_text())['weeks']
ok = True

def check(name, got, exp, tol=0.011):
    global ok
    good = abs(got - exp) <= tol
    ok &= good
    print(('OK  ' if good else 'FAIL'), name, 'got', round(got, 4), 'expected', exp)

def feats(values, t):
    if any((t - k) not in values for k in range(0, 11)):
        return None
    s = [values[t - k] for k in range(10, -1, -1)]
    if any(v <= 0 for v in s):
        return None
    g = [max(-0.5, min(0.5, (s[i] - s[i - 1]) / s[i - 1])) for i in range(1, 11)]
    return np.array(g + [values[t], sum(g) / 10, sum(g[-3:]) / 3]), values[t]

def predict(members, stats, feat):
    center = np.array(stats['center']); scale = np.array(stats['scale'])
    x = (feat - center) / scale
    preds = []
    for m in members:
        W1 = np.array(m['W1']); b1 = np.array(m['b1']); W2 = np.array(m['W2']); b2 = m['b2']
        yn = (np.tanh(x @ W1 + b1) @ W2 + b2) * stats['yStd'] + stats['yMean']
        preds.append(float(yn))
    return float(np.mean(preds)), float(np.std(preds))

for split, lo, hi, ens_key, out_key in [
    ('validation', 2011, 2015, 'proof', 'proof'),
    ('test', 2016, 2025, 'proof', 'proof'),
]:
    ens = model[ens_key]
    preds, actual, cur, stds = [], [], [], []
    for name, entry in panel.items():
        vals = {int(y): float(v) for y, v in entry['values'].items()}
        for target in range(lo, hi + 1):
            t = target - 5
            if t not in vals or target not in vals or vals[t] < 0.05 or vals[target] < 0.05:
                continue
            f = feats(vals, t)
            if f is None:
                continue
            feat, level = f
            rel, std = predict(ens['members'], ens['stats'], feat)
            preds.append(level * (1 + rel)); actual.append(vals[target]); cur.append(level); stds.append(std)
    preds = np.array(preds); actual = np.array(actual); cur = np.array(cur); stds = np.array(stds)
    mae = float(np.mean(np.abs(preds - actual)))
    pers = float(np.mean(np.abs(cur - actual)))
    gain = (mae - pers) / pers * 100
    print(f"{split}: n={len(preds)} MAE={mae:.4f} persistance={pers:.4f} gain={gain:.2f}%")
    check(f"{split} mae", mae, metrics['proof'][f"{'val' if split=='validation' else 'test'}_mae"], 0.001)
    check(f"{split} persistance", pers, metrics['proof'][f"{'val' if split=='validation' else 'test'}_persistence_mae"], 0.001)
    check(f"{split} gain %", gain, metrics['proof'][f"{'val' if split=='validation' else 'test'}_gain_pct"], 0.01)
    if split == 'test':
        half = np.abs(preds) * model['interval']['relative']
        cov = float(np.mean((actual >= preds - half) & (actual <= preds + half)))
        print(f"test coverage {cov*100:.2f}%")
        check("test coverage", cov, metrics['proof']['test_coverage'], 0.005)

        rule = cur * (1 + metrics['baselines']['same_change_everywhere_pct'] / 100)
        rule_gain = (float(np.mean(np.abs(rule - actual))) - pers) / pers * 100
        check("règle simple, gain test %", rule_gain, metrics['baselines']['same_change_test_gain_pct'], 0.05)

# Prévision des trajets : l'app affiche les chiffres du rapport d'entraînement
app_trips = json.loads((ROOT / 'app' / 'src' / 'data' / 'trip_model.json').read_text())
report = json.loads((ROOT / 'ia' / 'trip_metrics.json').read_text())
shown = app_trips['metrics']; days = report['test']['weekly_days_mae']
check('trajets, voitures entraînement', shown['trainCars'], report['train_cars'], 0)
check('trajets, voitures test', shown['testCars'], report['test']['cars'], 0)
check('trajets, erreur par semaine', shown['weeklyMae'], days['model'], 0.0001)
for key, base in [('gainVsLastWeekPct', 'same_as_last_week'), ('gainVsHabitPct', 'same_weekday_habit')]:
    check(f'trajets, gain contre {base} %', shown[key], (days['model'] / days[base] - 1) * 100, 0.06)

# Carburants : recalcul MAE sur les 52 dernières semaines
for key in ('e10', 'gazole'):
    series = [w[key] for w in fuel]
    X, Y = [], []
    for i in range(6, len(series) - 1):
        diffs = [(series[i - k] - series[i - k - 1]) * 100 for k in range(6)]
        dev = (series[i] - float(np.mean(series[i - 5:i + 1]))) * 100
        X.append(diffs + [dev, 1.0]); Y.append((series[i + 1] - series[i]) * 100)
    X = np.array(X); Y = np.array(Y)
    coef = np.array(model['fuel'][key]['coef'])
    pred = X[-52:] @ coef
    mae = float(np.mean(np.abs(pred - Y[-52:])))
    pers = float(np.mean(np.abs(Y[-52:])))
    check(f"fuel {key} MAE", mae, model['fuel'][key]['mae_cents'], 0.01)
    check(f"fuel {key} persistance", pers, model['fuel'][key]['persistence_mae_cents'], 0.01)
    check(f"fuel {key} gain %", (mae - pers) / pers * 100, model['fuel'][key]['gain_pct'], 0.05)

# Exemple §4 (fixture : 1 férié 2027-01-01, 25 congés hors janvier, télétravail mercredi)
def is_workday(d, holidays):
    if d.weekday() >= 5 or d.weekday() == 2: return False
    return d.isoformat() not in holidays
holidays = {'2027-01-01'}
jan = [datetime.date(2027, 1, day) for day in range(1, 32)]
days_jan = sum(1 for d in jan if is_workday(d, holidays))
leaves = []
d = datetime.date(2027, 2, 1)
while len(leaves) < 25:
    if is_workday(d, holidays): leaves.append(d)
    d += datetime.timedelta(days=1)
all_leaves = holidays | {x.isoformat() for x in leaves}
days_year = sum(1 for i in range(365) if is_workday(datetime.date(2027, 1, 1) + datetime.timedelta(days=i), all_leaves))
print('exemple: jours janvier', days_jan, 'jours année', days_year)
assert days_jan == 16 and days_year == 183
litres_km = 5.7 / 100
def row(days, km_ar=24):
    km = days * km_ar
    L = km * litres_km
    return km, L, L * 1.87, L * 2.26
for label, days, expected in [
    ('1 A/R', 1, (24, 1.4, 2.60, 3.1)),
    ('semaine', 4, (96, 5.5, 10, 12)),
    ('janvier', 16, (384, 22, 41, 49)),
    ('année', 183, (4400, 250, 470, 566)),
]:
    km, L, cost, co2 = row(days)
    def rk(x): return round(x / 100) * 100 if x >= 1000 else round(x)
    def rl(x): return round(x) if x >= 10 else round(x * 10) / 10
    def rc(x): return round(x / 10) * 10 if x >= 100 else (round(x) if x >= 10 else round(x * 10) / 10)
    def rco(x): return round(x) if x >= 10 else round(x * 10) / 10
    got = (rk(km), rl(L), rc(cost), rco(co2))
    good = got == expected
    ok &= good
    print(('OK  ' if good else 'FAIL'), label, 'got', got, 'expected', expected)

print('\nRESULT:', 'ALL OK' if ok else 'FAILURES')
raise SystemExit(0 if ok else 1)
