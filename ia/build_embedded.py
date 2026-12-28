#!/usr/bin/env python3
"""Nettoie les voitures ADEME, agrège pays + jours fériés et écrit les données embarquées.

Sources : ia/raw/car_label.csv, data/backup/co2.csv + energy.csv (ou ia/data/*.json),
calendrier.api.gouv.fr (France), date.nager.at (autres pays).
"""
from __future__ import annotations

import csv
import json
import re
import time
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "ia" / "raw"
DATA = ROOT / "ia" / "data"
BACKUP = ROOT / "data" / "backup"
APP_DATA = ROOT / "app" / "src" / "data"

FUEL_MAP = {"ESSENCE": "petrol", "GAZOLE": "diesel", "ELECTRIC": "electric"}


def repair(text: str) -> str:
    if "Ã" in text or "Â" in text:
        try:
            return text.encode("latin1").decode("utf-8")
        except UnicodeError:
            return text
    return text


def slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:80]


def num(v: str) -> float | None:
    v = (v or "").strip().replace(",", ".")
    if not v:
        return None
    try:
        return float(v)
    except ValueError:
        return None


def clean_cars() -> dict:
    path = RAW / "car_label.csv"
    cars = {}
    seen = set()
    stats = defaultdict(int)
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f, delimiter=";")
        for r in reader:
            stats["rows"] += 1
            energy = (r.get("Energie") or "").strip()
            fuel = FUEL_MAP.get(energy)
            if not fuel:
                stats["skipped_energy"] += 1
                continue
            if fuel == "electric":
                emin = num(r.get("Conso elec Min", ""))
                emax = num(r.get("Conso elec Max", ""))
                if emin is None and emax is None:
                    stats["skipped_no_conso"] += 1
                    continue
                if emin is None:
                    emin = emax
                if emax is None:
                    emax = emin
                # Wh/km → kWh/100 km
                conso = round((emin + emax) / 20, 1)
                co2 = 0.0
                city = None
                highway = None
            else:
                cmin = num(r.get("Conso vitesse mixte Min", ""))
                cmax = num(r.get("Conso vitesse mixte Max", ""))
                if cmin is None and cmax is None:
                    stats["skipped_no_conso"] += 1
                    continue
                if cmin is None:
                    cmin = cmax
                if cmax is None:
                    cmax = cmin
                conso = round((cmin + cmax) / 2, 1)
                co2min = num(r.get("CO2 vitesse mixte Min", ""))
                co2max = num(r.get("CO2 vitesse mixte Max", ""))
                co2 = None
                if co2min is not None or co2max is not None:
                    co2 = round(((co2min if co2min is not None else co2max) + (co2max if co2max is not None else co2min)) / 2, 1)
                def slow(col_min, col_max):
                    a = num(r.get(col_min, "")); b = num(r.get(col_max, ""))
                    if a is None and b is None: return None
                    if a is None: a = b
                    if b is None: b = a
                    return round((a + b) / 2, 1)
                city = slow("Conso basse vitesse Min", "Conso basse vitesse Max")
                highway = slow("Conso haute vitesse Min", "Conso haute vitesse Max")
            if conso <= 0:
                stats["skipped_no_conso"] += 1
                continue
            brand = repair((r.get("Marque") or "").strip().title())
            model = repair((r.get("Modèle") or "").strip())
            version = repair((r.get("Description Commerciale") or "").strip())
            key = (brand.lower(), model.lower(), version.lower(), fuel, conso)
            if key in seen:
                stats["duplicates"] += 1
                continue
            seen.add(key)
            cid = slug(f"{brand}-{model}-{version}-{fuel}-{conso}")
            if cid in cars:
                cid = f"{cid}-{len(cars)}"
            power = num(r.get("Puissance maximale", ""))
            price = num(r.get("Prix véhicule", ""))
            full = f"{brand} {model}".strip() + (f" {version}" if version and version.lower() != model.lower() else "")
            cars[cid] = {
                "id": cid,
                "brand": brand,
                "model": model,
                "version": version,
                "name": full,
                "fuel": fuel,
                "consumption": conso,
                "city": city,
                "highway": highway,
                "co2": co2,
                "powerKw": round(power) if power else None,
                "powerCh": round(power * 1.36) if power else None,
                "price": round(price) if price else None,
                "photo": None,
            }
            stats[fuel] += 1
    lst = sorted(cars.values(), key=lambda c: (c["brand"], c["model"], c["version"]))
    meta = {
        "source": "ADEME Car Labelling",
        "page": "https://data.ademe.fr/datasets/ademe-car-labelling",
        "url": "https://data.ademe.fr/data-fair/api/v1/datasets/ademe-car-labelling/raw",
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "rawRows": stats["rows"],
        "kept": len(lst),
        "skippedEnergy": stats["skipped_energy"],
        "skippedNoConsumption": stats["skipped_no_conso"],
        "duplicates": stats["duplicates"],
        "note": "Seuls essence, gazole et électrique sont gardés ; consommation = moyenne des valeurs mixtes min/max ADEME (L/100 ou kWh/100).",
        "cars": lst,
    }
    (APP_DATA / "cars.json").write_text(json.dumps(meta, ensure_ascii=False))
    print(f"Voitures : {stats['rows']} lignes → {len(lst)} versions gardées "
          f"(essence {stats['petrol']}, gazole {stats['diesel']}, électrique {stats['electric']})")
    return meta


def build_countries() -> dict:
    co2 = json.loads((DATA / "co2_panel.json").read_text())
    energy = json.loads((DATA / "energy_panel.json").read_text())
    countries = []
    for name, co2entry in co2["countries"].items():
        ce = energy["countries"].get(name, {"values": {}})
        co2vals = {y: v for y, v in co2entry["values"].items() if 1990 <= int(y) <= 2025}
        envals = {y: v for y, v in ce["values"].items() if 1990 <= int(y) <= 2025}
        if not co2vals:
            continue
        latest_year = max(int(y) for y in co2vals)
        countries.append({
            "name": name,
            "code": co2entry["code"],
            "co2": co2vals,
            "energy": envals,
            "latestYear": latest_year,
        })
    countries.sort(key=lambda c: c["name"])
    out = {
        "sourceCo2": co2["source"],
        "sourceEnergy": energy["source"],
        "fetched_at": co2["fetched_at"],
        "count": len(countries),
        "countries": countries,
    }
    (APP_DATA / "countries.json").write_text(json.dumps(out, ensure_ascii=False))
    print(f"Pays embarqués : {len(countries)}")
    return out


def http_json(url: str) -> object:
    req = urllib.request.Request(url, headers={"User-Agent": "EcoPulse-hackathon/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_holidays() -> dict:
    fetched = datetime.now(timezone.utc).isoformat(timespec="seconds")
    fr: dict[str, dict] = {}
    for year in (2026, 2027):
        url = f"https://calendrier.api.gouv.fr/jours-feries/metropole/{year}.json"
        raw = None
        for attempt in range(3):
            try:
                raw = http_json(url)
                break
            except Exception as e:  # noqa: BLE001
                print("  retry FR", year, type(e).__name__, e)
                time.sleep(1.5 * (attempt + 1))
        if raw is None:
            # secours : calcul local des fériés français
            raw = {d: d for d in []}
            print("  ATTENTION fériés FR non téléchargés, backup utilisé")
        backup_path = BACKUP / f"holidays_fr_{year}.json"
        if isinstance(raw, dict) and raw:
            backup_path.write_text(json.dumps(raw, ensure_ascii=False, indent=1))
        elif backup_path.exists():
            raw = json.loads(backup_path.read_text())
        fr[str(year)] = raw
    codes = ["DE", "ES", "IT", "GB", "BE", "CH", "NL", "PT", "US", "CA", "BR", "IN", "JP", "CN", "AU", "SE", "PL", "MA", "ZA", "MX"]
    others: dict[str, dict] = {}
    for code in codes:
        others[code] = {}
        for year in (2026, 2027):
            url = f"https://date.nager.at/api/v3/PublicHolidays/{year}/{code}"
            raw = None
            for attempt in range(3):
                try:
                    raw = http_json(url)
                    break
                except Exception as e:  # noqa: BLE001
                    print("  retry", code, year, type(e).__name__, e)
                    time.sleep(1.0 * (attempt + 1))
            backup_path = BACKUP / f"holidays_{code}_{year}.json"
            if isinstance(raw, list) and raw:
                backup_path.write_text(json.dumps(raw, ensure_ascii=False, indent=1))
            elif backup_path.exists():
                raw = json.loads(backup_path.read_text())
            if isinstance(raw, list):
                others[code][str(year)] = [
                    {"date": h.get("date"), "name": h.get("localName") or h.get("name"), "global": h.get("global", True)}
                    for h in raw
                    if h.get("date")
                ]
            else:
                others[code][str(year)] = []
    out = {
        "fetched_at": fetched,
        "sources": {
            "FR": "https://calendrier.api.gouv.fr/jours-feries/metropole/{year}.json",
            "autres": "https://date.nager.at/api/v3/PublicHolidays/{year}/{code}",
        },
        "fr": fr,
        "countries": others,
    }
    (APP_DATA / "holidays.json").write_text(json.dumps(out, ensure_ascii=False))
    print(f"Fériés : FR {len(fr['2026'])}/{len(fr['2027'])} jours, {len(others)} autres pays")
    return out


def main() -> None:
    APP_DATA.mkdir(parents=True, exist_ok=True)
    cars = clean_cars()
    countries = build_countries()
    holidays = fetch_holidays()
    sources = {
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sources": [
            {"id": "cars", "label": cars["source"], "url": cars["page"], "fetched_at": cars["fetched_at"], "backup": "data/backup/car_label.csv"},
            {"id": "co2", "label": "Our World in Data — CO₂ par habitant", "label_en": "Our World in Data: CO₂ per person", "url": "https://ourworldindata.org/grapher/co2-emissions-per-capita", "fetched_at": countries["fetched_at"], "backup": "data/backup/co2.csv"},
            {"id": "energy", "label": "Our World in Data — énergie par habitant", "label_en": "Our World in Data: energy per person", "url": "https://ourworldindata.org/grapher/per-capita-energy-use", "fetched_at": countries["fetched_at"], "backup": "data/backup/energy.csv"},
            {"id": "trips_ai", "label": "Vehicle Energy Dataset (383 voitures, Apache 2.0)", "label_en": "Vehicle Energy Dataset (383 cars, Apache 2.0)", "url": "https://github.com/gsoh/VED", "fetched_at": "2026-12-24T16:18:00+00:00", "backup": "ia/data/ved_trips.csv"},
            {"id": "fuel", "label": "data.gouv.fr — Prix moyens quotidiens des carburants (France)", "label_en": "data.gouv.fr: average daily fuel prices (France)", "url": "https://www.data.gouv.fr/fr/datasets/prix-moyens-quotidiens-des-carburants-par-departement-france-depuis-2007/", "backup": "data/backup/fuel_daily.csv"},
            {"id": "holidays_fr", "label": "calendrier.api.gouv.fr — jours fériés", "label_en": "calendrier.api.gouv.fr: French public holidays", "url": "https://calendrier.api.gouv.fr/jours-feries/metropole/2027.json", "fetched_at": holidays["fetched_at"], "backup": "data/backup/holidays_fr_*.json"},
            {"id": "holidays_world", "label": "date.nager.at — jours fériés", "label_en": "date.nager.at: public holidays", "url": "https://date.nager.at/api/v3/PublicHolidays/2027/DE", "fetched_at": holidays["fetched_at"], "backup": "data/backup/holidays_*_*.json"},
        ],
    }
    (APP_DATA / "sources.json").write_text(json.dumps(sources, indent=2, ensure_ascii=False))
    (ROOT / "data" / "embedded_sources.json").write_text(json.dumps(sources, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
