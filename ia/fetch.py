#!/usr/bin/env python3
"""Télécharge et fige les données sources (OWID, prix carburants data.gouv).

Usage : python3 ia/fetch.py
Écrit : ia/raw/*.csv, ia/raw/sources.json, data/backup/*.csv, ia/data/*.json
En cas d'échec réseau, réutilise la copie brute existante (solution de secours).
"""
from __future__ import annotations

import csv
import hashlib
import json
import shutil
import sys
import time
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "ia" / "raw"
DATA = ROOT / "ia" / "data"
BACKUP = ROOT / "data" / "backup"

SOURCES = {
    "co2.csv": {
        "url": "https://ourworldindata.org/grapher/co2-emissions-per-capita.csv?v=1&csvType=full&useColumnShortNames=true",
        "label": "Our World in Data — CO₂ par habitant (emissions_total_per_capita)",
        "page": "https://ourworldindata.org/grapher/co2-emissions-per-capita",
    },
    "energy.csv": {
        "url": "https://ourworldindata.org/grapher/per-capita-energy-use.csv?v=1&csvType=full&useColumnShortNames=true",
        "label": "Our World in Data — énergie par habitant (total_energy_supply_per_capita_kwh)",
        "page": "https://ourworldindata.org/grapher/per-capita-energy-use",
    },
    "fuel_daily.csv": {
        "url": "https://static.data.gouv.fr/resources/prix-moyens-quotidiens-des-carburants-par-departement-france-depuis-2007/024ec307-dd27-44a6-a8ee-d4e10043ffe6/20261223-051258/prix-quotidiens-france.csv",
        "label": "data.gouv.fr — Prix moyens quotidiens des carburants, France entière (depuis 2007)",
        "page": "https://www.data.gouv.fr/fr/datasets/prix-moyens-quotidiens-des-carburants-par-departement-france-depuis-2007/",
    },
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def download(name: str, url: str) -> tuple[Path, str]:
    RAW.mkdir(parents=True, exist_ok=True)
    BACKUP.mkdir(parents=True, exist_ok=True)
    dest = RAW / name
    status = "downloaded"
    last_error = ""
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "EcoPulse-hackathon/1.0"})
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = resp.read()
            if len(data) < 1000:
                raise IOError(f"réponse trop courte ({len(data)} octets)")
            tmp = dest.with_suffix(dest.suffix + ".tmp")
            tmp.write_bytes(data)
            tmp.replace(dest)
            last_error = ""
            break
        except Exception as e:  # noqa: BLE001
            last_error = f"{type(e).__name__}: {e}"
            time.sleep(1.5 * (attempt + 1))
    else:
        if dest.exists():
            status = f"fallback_cache ({last_error})"
        else:
            raise SystemExit(f"Échec téléchargement {name}: {last_error}")
    shutil.copy2(dest, BACKUP / name)
    return dest, status


def build_co2_panel(path: Path) -> dict:
    countries: dict[str, dict] = defaultdict(lambda: {"code": "", "values": {}})
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            code = (row.get("code") or "").strip()
            if len(code) != 3:
                continue
            try:
                year = int(row["year"])
                val = float(row["emissions_total_per_capita"])
            except (KeyError, ValueError):
                continue
            c = countries[row["entity"]]
            c["code"] = code
            c["values"][str(year)] = round(val, 6)
    return dict(sorted(countries.items()))


def build_energy_panel(path: Path) -> dict:
    countries: dict[str, dict] = defaultdict(lambda: {"code": "", "values": {}})
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            code = (row.get("code") or "").strip()
            if len(code) != 3:
                continue
            try:
                year = int(row["year"])
                val = float(row["total_energy_supply_per_capita_kwh"])
            except (KeyError, ValueError):
                continue
            c = countries[row["entity"]]
            c["code"] = code
            c["values"][str(year)] = round(val, 1)
    return dict(sorted(countries.items()))


def build_fuel_weekly(path: Path) -> dict:
    """Moyennes hebdomadaires (semaine lundi→dimanche) depuis 2022."""
    buckets: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            fuel = row.get("carburant", "")
            if fuel not in ("e10", "gazole"):
                continue
            d = row.get("date", "")
            if d < "2022-01-01":
                continue
            try:
                val = float(row["prix_moyen"])
            except (KeyError, ValueError):
                continue
            y, m, day = map(int, d.split("-"))
            # lundi de la semaine, sans dépendance externe
            wd = datetime(y, m, day).weekday()
            from datetime import date, timedelta
            monday = date(y, m, day) - timedelta(days=wd)
            buckets[monday.isoformat()][fuel].append(val)
    series = []
    for week in sorted(buckets):
        b = buckets[week]
        if len(b.get("e10", [])) < 4 or len(b.get("gazole", [])) < 4:
            continue
        series.append({
            "week": week,
            "e10": round(sum(b["e10"]) / len(b["e10"]), 4),
            "gazole": round(sum(b["gazole"]) / len(b["gazole"]), 4),
        })
    return {
        "source": SOURCES["fuel_daily.csv"]["label"],
        "url": SOURCES["fuel_daily.csv"]["url"],
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "note": "Moyenne France entière des prix moyens quotidiens, agrégée par semaine (lundi).",
        "weeks": series,
    }


def main() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    DATA.mkdir(parents=True, exist_ok=True)
    sources_meta = {}
    paths = {}
    for name, meta in SOURCES.items():
        path, status = download(name, meta["url"])
        paths[name] = path
        rows = 0
        with path.open(newline="", encoding="utf-8") as f:
            for _ in csv.reader(f):
                rows += 1
        sources_meta[name] = {
            "label": meta["label"],
            "page": meta["page"],
            "url": meta["url"],
            "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "status": status,
            "bytes": path.stat().st_size,
            "rows": rows - 1,
            "sha256": sha256(path),
            "backup": f"data/backup/{name}",
        }
        print(f"{name}: {status}, {rows - 1} lignes, {path.stat().st_size} octets")

    co2 = build_co2_panel(paths["co2.csv"])
    energy = build_energy_panel(paths["energy.csv"])
    fuel = build_fuel_weekly(paths["fuel_daily.csv"])

    (DATA / "co2_panel.json").write_text(json.dumps({
        "source": SOURCES["co2.csv"]["label"],
        "page": SOURCES["co2.csv"]["page"],
        "fetched_at": sources_meta["co2.csv"]["fetched_at"],
        "countries": co2,
    }, ensure_ascii=False))
    (DATA / "energy_panel.json").write_text(json.dumps({
        "source": SOURCES["energy.csv"]["label"],
        "page": SOURCES["energy.csv"]["page"],
        "fetched_at": sources_meta["energy.csv"]["fetched_at"],
        "countries": energy,
    }, ensure_ascii=False))
    (DATA / "fuel_weekly.json").write_text(json.dumps(fuel, ensure_ascii=False))
    (RAW / "sources.json").write_text(json.dumps(sources_meta, indent=2, ensure_ascii=False))

    years = [int(y) for c in co2.values() for y in c["values"]]
    print(f"Panneau CO₂ : {len(co2)} pays, années {min(years)}–{max(years)}")
    print(f"Panneau énergie : {len(energy)} pays")
    print(f"Carburants : {len(fuel['weeks'])} semaines ({fuel['weeks'][0]['week']} → {fuel['weeks'][-1]['week']})")
    if len(fuel["weeks"]) < 100:
        print("ATTENTION : peu de semaines carburant", file=sys.stderr)


if __name__ == "__main__":
    main()
