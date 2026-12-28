#!/usr/bin/env python3
"""Données en ligne complémentaires avec copie de secours :
- indice Liste rouge (OWID), moyenne mondiale (OWID World)
- espèces menacées observées (GBIF) autour de Versailles
- actus (flux Vert en français, The Conversation en anglais)
- stations-service autour de Versailles → La Défense (data.economie.gouv.fr)
"""
from __future__ import annotations

import csv
import html
import json
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DATA = ROOT / "app" / "src" / "data"
BACKUP = ROOT / "data" / "backup"
RAW = ROOT / "ia" / "raw"
UA = {"User-Agent": "EcoPulse-hackathon/1.0"}


def fetch(url: str, tries: int = 3, timeout: int = 45) -> bytes:
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"{url}: {last}")


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def build_rli() -> None:
    url = "https://ourworldindata.org/grapher/red-list-index.csv?v=1&csvType=full&useColumnShortNames=true"
    dest = BACKUP / "red_list_index.csv"
    try:
        data = fetch(url, timeout=60)
        dest.write_bytes(data)
        status = "downloaded"
    except Exception as e:  # noqa: BLE001
        print("RLI secours:", e)
        status = "fallback_cache"
    out: dict[str, dict] = {}
    with dest.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            code = (row.get("code") or "").strip()
            if len(code) != 3:
                continue
            try:
                y = int(row["year"])
                v = float(row["_15_5_1__er_rsk_lst"])
            except (KeyError, ValueError):
                continue
            if y >= 2000:
                out.setdefault(row["entity"], {})[str(y)] = round(v, 3)
    (APP_DATA / "rli.json").write_text(json.dumps({
        "source": "Our World in Data — Red List Index (IUCN)",
        "url": "https://ourworldindata.org/grapher/red-list-index",
        "fetched_at": now(),
        "status": status,
        "note": "1 = risque d'extinction minimal ; 0 = toutes les espèces éteintes.",
        "countries": out,
    }, ensure_ascii=False))
    print("RLI:", len(out), "pays")


def build_world() -> None:
    world = {"co2": {}, "energy": {}}
    with (BACKUP / "co2.csv").open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row.get("entity") == "World":
                try:
                    y = int(row["year"])
                    if 1990 <= y <= 2025:
                        world["co2"][str(y)] = round(float(row["emissions_total_per_capita"]), 4)
                except (KeyError, ValueError):
                    pass
    with (BACKUP / "energy.csv").open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row.get("entity") == "World":
                try:
                    y = int(row["year"])
                    if 1990 <= y <= 2025:
                        world["energy"][str(y)] = round(float(row["total_energy_supply_per_capita_kwh"]), 1)
                except (KeyError, ValueError):
                    pass
    (APP_DATA / "world_extra.json").write_text(json.dumps({
        "source": "Our World in Data (entité World)",
        "fetched_at": now(),
        **world,
    }, ensure_ascii=False))
    print("World:", len(world["co2"]), "années CO2,", len(world["energy"]), "années énergie")


def common_names(key: int) -> dict[str, str]:
    """Nom courant le plus cité par GBIF, en français et en anglais (même règle que species.ts)."""
    data = json.loads(fetch(f"https://api.gbif.org/v1/species/{key}/vernacularNames?limit=200", timeout=30).decode())
    names = {}
    for lang, code in (("fr", "fra"), ("en", "eng")):
        votes: dict[str, list[str]] = {}
        for r in data.get("results", []):
            name = re.sub(r"\s*\(.*?\)", "", r.get("vernacularName", "")).split(",")[0].strip()
            if r.get("language") == code and len(name) > 3 and not name.isupper():
                votes.setdefault(name.lower(), []).append(name)
        if votes:
            spellings = max(votes.values(), key=len)
            best = max(spellings, key=spellings.count)
            names[lang] = best[0].upper() + best[1:]
    return names


def build_species() -> None:
    lat, lon, dlat, dlon = 48.8049, 2.1204, 0.5, 0.7
    poly = (f"POLYGON(({lon-dlon} {lat-dlat},{lon+dlon} {lat-dlat},"
            f"{lon+dlon} {lat+dlat},{lon-dlon} {lat+dlat},{lon-dlon} {lat-dlat}))")
    all_species: dict[str, dict] = {}
    counts: dict[str, int] = {}
    status = "downloaded"
    backup_file = BACKUP / "species_versailles.json"
    try:
        for cat in ("CR", "EN", "VU"):
            params = {
                "geometry": poly,
                "hasCoordinate": "true",
                "occurrenceStatus": "PRESENT",
                "limit": "80",
                "taxonKey": "1",  # Animalia
                "iucn_red_list_category": cat,
            }
            url = "https://api.gbif.org/v1/occurrence/search?" + urllib.parse.urlencode(params)
            data = json.loads(fetch(url, timeout=45).decode())
            counts[cat] = data.get("count", 0)
            for r in data.get("results", []):
                sp = r.get("species")
                if not sp:
                    continue
                if r.get("basisOfRecord") in ("LIVING_SPECIMEN", "FOSSIL_SPECIMEN", "MATERIAL_SAMPLE"):
                    continue
                est = (r.get("establishmentMeans") or "").upper()
                if est in ("INTRODUCED", "MANAGED", "CULTIVATED"):
                    continue
                key = sp
                if key not in all_species:
                    all_species[key] = {
                        "species": sp,
                        "scientificName": r.get("scientificName") or sp,
                        "vernacularName": r.get("vernacularName") or "",
                        "category": cat,
                        "year": r.get("year") or r.get("eventDate", "")[:4] if r.get("eventDate") else r.get("year"),
                        "basisOfRecord": r.get("basisOfRecord"),
                        "stateProvince": r.get("stateProvince") or r.get("country") or "",
                        "taxonKey": r.get("speciesKey") or r.get("taxonKey"),
                    }
            time.sleep(0.4)
        payload = {
            "source": "GBIF — occurrence/search (iucn_red_list_category CR/EN/VU)",
            "url": "https://api.gbif.org/v1/occurrence/search",
            "fetched_at": now(),
            "status": status,
            "place": "Versailles (48.8049, 2.1204), rayon ~50 km",
            "counts": counts,
            "species": sorted(all_species.values(), key=lambda s: ({"CR": 0, "EN": 1, "VU": 2}[s["category"]], s["species"]))[:24],
        }
        backup_file.write_text(json.dumps(payload, ensure_ascii=False, indent=1))
    except Exception as e:  # noqa: BLE001
        print("GBIF secours:", e)
        payload = json.loads(backup_file.read_text())
        payload["status"] = "fallback_cache"
        payload["error"] = str(e)
    for item in payload["species"]:
        try:
            item["names"] = common_names(item["taxonKey"])
        except Exception as e:  # noqa: BLE001
            print("Nom courant:", item["species"], e)
    (APP_DATA / "species_backup.json").write_text(json.dumps(payload, ensure_ascii=False))
    print("Espèces:", len(payload["species"]), "espèces, compteurs", payload.get("counts"))


NEWS_FEEDS = {
    "fr": ("Vert", "https://vert.eco/feed/", "vert_feed.xml"),
    "en": ("The Conversation", "https://theconversation.com/global/environment/articles.atom", "conversation_feed.xml"),
}
NEWS_TOPICS = {
    "climat": r"climat|canicule|réchauff|\bcop\d*\b|carbone|carbon|warming|heatwave|emission",
    "energie": r"énergie|électric|nucléaire|pétrole|\bgaz\b|solaire|éolien|energy|electric|nuclear|\boil\b|\bgas\b|solar|wind power",
    "transports": r"transport|voiture|vélo|\btrains?\b|avion|\bbus\b|mobilité|\bcars?\b|bicycle|cycling|flight|aviation",
    "nature": r"biodivers|espèce|forêt|océan|animal|pesticide|nature|arbre|species|forest|ocean|wildlife|\btrees?\b|\bbirds?\b",
}


def plain(text: str) -> str:
    text = re.sub(r"<figure.*?</figure>", " ", html.unescape(text), flags=re.S)
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text)).split())


def build_news() -> None:
    items = []
    status = "downloaded"
    atom = "{http://www.w3.org/2005/Atom}"
    for lang, (name, url, backup) in NEWS_FEEDS.items():
        backup_file = BACKUP / backup
        try:
            backup_file.write_bytes(fetch(url, timeout=40))
        except Exception as e:  # noqa: BLE001
            print("News secours:", name, e)
            status = "fallback_cache"
        root = ET.parse(backup_file).getroot()
        entries = [(i.findtext("title"), i.findtext("link"), i.findtext("pubDate"), i.findtext("description"))
                   for i in root.findall(".//item")]
        entries += [(e.findtext(f"{atom}title"), e.find(f"{atom}link").get("href"), e.findtext(f"{atom}published"),
                     e.findtext(f"{atom}summary") or e.findtext(f"{atom}content")) for e in root.findall(f"{atom}entry")]
        for title, link, date, desc in entries:
            title, desc = plain(title or ""), plain(desc or "")
            if not title or not link:
                continue
            text = f"{title} {desc[:600]}".lower()
            topics = [t for t, words in NEWS_TOPICS.items() if re.search(words, text)]
            if not topics:  # hors sujet pour l'app (politique, vie quotidienne…)
                continue
            summary = desc if len(desc) <= 220 else desc[:220].rsplit(" ", 1)[0] + "…"
            items.append({
                "title": title, "link": link.strip(), "date": date or "", "summary": summary, "source": name, "lang": lang,
                "topics": topics,
            })
    payload = {
        "source": {lang: f"{name} — {url}" for lang, (name, url, _) in NEWS_FEEDS.items()},
        "fetched_at": now(),
        "status": status,
        "note": "Flux figés au moment de la récupération (CORS empêche la lecture directe dans le navigateur).",
        "items": items,
    }
    (APP_DATA / "news.json").write_text(json.dumps(payload, ensure_ascii=False))
    print("Actus:", len(items), "articles")


def build_stations() -> None:
    base = "https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-carburants-quotidien/records"
    center = (2.178, 48.849)  # milieu Versailles → La Défense
    radius = "16km"
    where = f"within_distance(geom, geom'POINT({center[0]} {center[1]})', {radius}) and prix_valeur is not null"
    rows = []
    try:
        for offset in range(0, 1200, 100):
            url = base + "?" + urllib.parse.urlencode({
                "where": where, "limit": 100, "offset": offset,
                "select": "id,adresse,ville,cp,geom,prix_nom,prix_valeur,prix_maj",
            })
            data = json.loads(fetch(url, timeout=45).decode())
            res = data.get("results", [])
            rows.extend(res)
            if len(res) < 100:
                break
            time.sleep(0.25)
        raw_payload = {"source": "data.economie.gouv.fr — prix-carburants-quotidien", "fetched_at": now(), "center": center, "radius": radius, "rows": rows}
        (BACKUP / "fuel_stations_route.json").write_text(json.dumps(raw_payload, ensure_ascii=False))
        status = "downloaded"
    except Exception as e:  # noqa: BLE001
        print("Stations secours:", e)
        raw_payload = json.loads((BACKUP / "fuel_stations_route.json").read_text())
        rows = raw_payload["rows"]
        status = "fallback_cache"
    stations: dict[str, dict] = {}
    for r in rows:
        sid = str(r.get("id"))
        s = stations.setdefault(sid, {
            "id": sid,
            "address": f"{r.get('adresse','')}, {r.get('cp','')} {r.get('ville','')}".strip(", "),
            "lat": (r.get("geom") or {}).get("lat"),
            "lon": (r.get("geom") or {}).get("lon"),
            "prices": {},
            "updatedAt": r.get("prix_maj"),
        })
        name = (r.get("prix_nom") or "").upper()
        val = r.get("prix_valeur")
        if s["lat"] is None or val is None:
            continue
        if name in ("E10", "SP95-E10"):
            s["prices"]["petrol"] = val
        elif name == "GAZOLE":
            s["prices"]["diesel"] = val
    clean = [s for s in stations.values() if s["lat"] is not None and s["prices"]]
    payload = {
        "source": "data.economie.gouv.fr — Prix des carburants en France, flux quotidien",
        "url": "https://www.data.gouv.fr/fr/datasets/prix-des-carburants-en-france-flux-quotidien-1/",
        "fetched_at": now(),
        "status": status,
        "center": {"lon": center[0], "lat": center[1]},
        "radiusKm": 16,
        "note": "E10 → essence, Gazole → gazole ; stations autour de Versailles–La Défense.",
        "count": len(clean),
        "stations": sorted(clean, key=lambda s: s["id"]),
    }
    (APP_DATA / "fuel_stations_backup.json").write_text(json.dumps(payload, ensure_ascii=False))
    print("Stations:", len(clean), "stations avec prix")


def main() -> None:
    APP_DATA.mkdir(parents=True, exist_ok=True)
    BACKUP.mkdir(parents=True, exist_ok=True)
    # copie des prix hebdo agrégés pour l'app
    weekly = ROOT / "ia" / "data" / "fuel_weekly.json"
    if weekly.exists():
        (APP_DATA / "fuel_weekly.json").write_text(weekly.read_text())
    build_rli()
    build_world()
    build_species()
    build_news()
    build_stations()


if __name__ == "__main__":
    main()
