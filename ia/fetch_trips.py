#!/usr/bin/env python3
"""Résume le Vehicle Energy Dataset (VED) en un trajet par ligne.

VED : 383 voitures particulières, Ann Arbor (États-Unis), nov. 2017 – nov. 2018.
Oh, LeBlanc, Peng (IEEE T-ITS, 2020) — https://github.com/gsoh/VED — licence Apache 2.0.

Usage : python3 ia/fetch_trips.py   (archives de 176 Mo gardées dans ia/raw/ved, hors Git)
Écrit  : ia/data/ved_trips.csv (voiture, trajet, jour décimal, km, minutes). Aucune position GPS gardée.
"""
from __future__ import annotations

import csv
import subprocess
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "ia" / "raw" / "ved"
OUT = ROOT / "ia" / "data" / "ved_trips.csv"
URL = "https://github.com/gsoh/VED/raw/master/Data/VED_DynamicData_Part{}.7z"


def archive(part: int) -> Path:
    RAW.mkdir(parents=True, exist_ok=True)
    dest = RAW / f"p{part}.7z"
    if not dest.exists():
        req = urllib.request.Request(URL.format(part), headers={"User-Agent": "EcoPulse-hackathon/1.0"})
        tmp = dest.with_suffix(".tmp")
        with urllib.request.urlopen(req, timeout=60) as r, tmp.open("wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
        tmp.replace(dest)
    return dest


def main() -> None:
    trips: dict[tuple[int, int], list[float]] = {}  # (voiture, trajet) -> [jour, km, dernier ms]
    for part in (1, 2):
        proc = subprocess.Popen(["bsdtar", "-xOf", str(archive(part))], stdout=subprocess.PIPE)
        assert proc.stdout is not None
        for line in proc.stdout:
            f = line.split(b",", 7)
            if len(f) < 8 or f[0] == b"DayNum":
                continue
            key = (int(float(f[1])), int(float(f[2])))
            ms = float(f[3])
            speed = 0.0 if f[6] in (b"NaN", b"") else float(f[6])
            t = trips.get(key)
            if t is None:
                trips[key] = [float(f[0]), 0.0, ms]
                continue
            dt = ms - t[2]
            if 0 < dt <= 60000:  # trou de plus d'une minute : distance inconnue, non comptée
                t[1] += speed * dt / 3.6e6
            t[2] = max(t[2], ms)
        if proc.wait() != 0:
            raise SystemExit(f"Archive {part} illisible")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["veh", "trip", "day", "km", "minutes"])
        for (veh, trip), (day, km, ms) in sorted(trips.items(), key=lambda kv: (kv[0][0], kv[1][0])):
            w.writerow([veh, trip, f"{day:.4f}", f"{km:.3f}", f"{ms / 60000:.1f}"])
    print(f"{len(trips)} trajets, {len({k[0] for k in trips})} voitures, {sum(t[1] for t in trips.values()):.0f} km")


if __name__ == "__main__":
    main()
