#!/usr/bin/env python3
"""Photos des voitures : image principale Wikipédia + métadonnées Wikimedia Commons.

1) Pour chaque modèle, récupère l'image principale de l'article Wikipédia (API REST).
2) Interroge Commons en lot pour l'auteur, la licence et l'URL 1000 px.
3) Télécharge dans app/public/cars/, écrit app/src/data/photos.json et met à jour cars.json.
Les photos sont ensuite vérifiées à l'œil (planche contact) : `verified` passe à true.
"""
from __future__ import annotations

import html
import io
import json
import re
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
APP_DATA = ROOT / "app" / "src" / "data"
PUBLIC = ROOT / "app" / "public" / "cars"
UA = {"User-Agent": "EcoPulseHackathon/1.0 (hackathon project; Wikimedia API)"}

TARGETS = [
    {"slug": "renault-clio", "car": "renault-clio-clio-67ch-petrol-5-7", "wiki": "Renault Clio", "label": "Renault Clio V"},
    {"slug": "peugeot-208", "car": "peugeot-208-208-101ch-petrol-5-3", "wiki": "Peugeot 208", "label": "Peugeot 208 II"},
    {"slug": "peugeot-2008", "car": "peugeot-2008-2008-110ch-diesel-4-6", "wiki": "Peugeot 2008", "label": "Peugeot 2008 II"},
    {"slug": "citroen-c3", "car": "citroen-c3-c3-102ch-diesel-4-4", "wiki": "Citroën C3", "label": "Citroën C3 III"},
    {"slug": "citroen-c4", "car": "citroen-c4-c4-110ch-diesel-4-4", "wiki": "Citroën C4", "label": "Citroën C4 III"},
    {"slug": "dacia-sandero", "car": "dacia-sandero-sandero-67ch-petrol-5-3", "wiki": "Dacia Sandero", "label": "Dacia Sandero III"},
    {"slug": "renault-captur", "car": "renault-captur-captur-91ch-petrol-5-9", "wiki": "Renault Captur", "label": "Renault Captur II"},
    {"slug": "renault-zoe", "car": "renault-zoe-zoe-51kw-electric-17-4", "wiki": "Renault Zoe", "label": "Renault Zoe"},
    {"slug": "tesla-model-3", "car": "tesla-model-3-model-3-153kw-electric-14-7", "wiki": "Tesla Model 3", "label": "Tesla Model 3"},
    {"slug": "nissan-leaf", "car": "nissan-leaf-leaf-40kwh-electric-14-9", "wiki": "Nissan Leaf", "label": "Nissan Leaf II"},
    {"slug": "toyota-yaris", "car": "toyota-yaris-yaris-1-0l-70ch-vvt-i-dynamic-business-rds-pack-design-rds-pack-pet", "wiki": "Toyota Yaris", "label": "Toyota Yaris IV"},
    {"slug": "ford-fiesta", "car": "ford-fiesta-fiesta-1-1-75ch-s-s-bvm5-petrol-5-5", "wiki": "Ford Fiesta", "label": "Ford Fiesta VII"},
    {"slug": "fiat-500", "car": "fiat-500-500e-berline-lectrique-42-kwh-electric-14-4", "wiki": "Fiat 500e", "label": "Fiat 500e"},
    {"slug": "opel-corsa", "car": "opel-corsa-corsa-101ch-petrol-5-3", "wiki": "Opel Corsa", "label": "Opel Corsa F"},
    {"slug": "kia-ev6", "car": "kia-ev6-ev6-moteur-lectrique-125kw-170ch-electric-16-6", "wiki": "Kia EV6", "label": "Kia EV6"},
    {"slug": "kia-stonic", "car": "kia-stonic-stonic-1-0-essence-t-gdi-100ch-bvm6-gt-line-petrol-5-6", "wiki": "Kia Stonic", "label": "Kia Stonic"},
    {"slug": "hyundai-i10", "car": "hyundai-i-10-nouvelle-i10-1-0-100ch-n-line-petrol-5-4", "wiki": "Hyundai i10", "label": "Hyundai i10 III"},
    {"slug": "nissan-juke", "car": "nissan-juke-dig-t-114ch-bvm-n-connecta-business-tekna-opt-19-n-design-opt-19-pet", "wiki": "Nissan Juke", "label": "Nissan Juke II"},
    {"slug": "peugeot-308", "car": "peugeot-308-308-110ch-petrol-5-8", "wiki": "Peugeot 308", "label": "Peugeot 308 III"},
    {"slug": "skoda-karoq", "car": "skoda-karoq-karoq-1-0-tsi-110ch-4-2-bvm6-norme-ap-freins-15-ambition-classe-a-av", "wiki": "Škoda Karoq", "label": "Škoda Karoq"},
    {"slug": "volkswagen-t-roc", "car": "volkswagen-t-roc-t-roc-1-0-tsi-110ch-traction-suv-bvm6-pn-de-16-17-petrol-5-9", "wiki": "Volkswagen T-Roc", "label": "Volkswagen T-Roc"},
    {"slug": "audi-a3", "car": "audi-a3-a3-sportback-facelift-30-tdi-116ch-s-tronic-7-diesel-5-1", "wiki": "Audi A3", "label": "Audi A3 8Y Sportback"},
    {"slug": "bmw-x2", "car": "b-m-w-x2-x2-sdrive18d-diesel-5-2", "wiki": "BMW X2", "label": "BMW X2"},
    {"slug": "mini-countryman", "car": "mini-countryman-mini-cooper-countryman-f60-petrol-6-7", "wiki": "Mini Countryman", "label": "Mini Countryman F60"},
    {"slug": "porsche-taycan", "car": "porsche-taycan-taycan-electric-22-9", "wiki": "Porsche Taycan", "label": "Porsche Taycan"},
    {"slug": "alfa-romeo-giulia", "car": "alfa-romeo-giulia-giulia-2-0-t-essence-200ch-at8-petrol-7-2", "wiki": "Alfa Romeo Giulia (952)", "label": "Alfa Romeo Giulia"},
    {"slug": "ds3-crossback", "car": "ds-3-crossback-3-crossback-130ch-diesel-5-0", "wiki": "DS 3 Crossback", "label": "DS 3 Crossback"},
]


def http_json(url: str, tries: int = 5) -> dict | list:
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=45) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            last = e
            wait = 4.0 if "429" in str(e) else 2.0 * (attempt + 1)
            time.sleep(wait)
    raise RuntimeError(f"échec {url}: {last}")


def wiki_page_image(title: str) -> dict | None:
    for lang in ("en", "fr"):
        url = f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/{urllib.parse.quote(title.replace(' ', '_'))}"
        try:
            data = http_json(url)
        except Exception:
            continue
        original = (data.get("originalimage") or {}).get("source")
        if not original:
            continue
        original_clean = original.split("?")[0]
        m = re.search(r"/commons/(?:thumb/)?[0-9a-f]/[0-9a-f]{2}/([^/]+)", original_clean)
        if not m:
            continue
        filename = urllib.parse.unquote(m.group(1))
        return {"lang": lang, "filename": filename, "original": original_clean}
    return None


def strip_html(value: str) -> str:
    text = re.sub(r"<[^>]+>", "", value or "")
    return html.unescape(text).strip()


def commons_metadata(filenames: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for i in range(0, len(filenames), 20):
        chunk = filenames[i:i + 20]
        titles = "|".join("File:" + f for f in chunk)
        params = {
            "action": "query",
            "titles": titles,
            "prop": "imageinfo",
            "iiprop": "url|size|mime|extmetadata",
            "iiurlwidth": 1000,
            "format": "json",
        }
        url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params)
        data = http_json(url)
        # mapping normalisé → demandé
        norm = {}
        for n in data.get("query", {}).get("normalized", []):
            norm[n["to"]] = n["from"]
        for p in data.get("query", {}).get("pages", {}).values():
            title = p.get("title", "")
            requested = norm.get(title, title)
            fname = requested.replace("File:", "")
            ii = (p.get("imageinfo") or [{}])[0]
            if not ii:
                continue
            md = ii.get("extmetadata", {})
            out[fname] = {
                "thumb": ii.get("thumburl") or ii.get("url"),
                "url": ii.get("url"),
                "page": ii.get("descriptionurl"),
                "width": ii.get("width"),
                "height": ii.get("height"),
                "license": strip_html(md.get("LicenseShortName", {}).get("value", "")),
                "licenseUrl": strip_html(md.get("LicenseUrl", {}).get("value", "")),
                "author": strip_html(md.get("Artist", {}).get("value", "")),
                "description": strip_html(md.get("ImageDescription", {}).get("value", ""))[:260],
                "date": strip_html(md.get("DateTimeOriginal", {}).get("value", ""))[:40],
            }
        time.sleep(1.5)
    return out


def download_image(url: str, slug: str) -> None:
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            img = Image.open(io.BytesIO(data)).convert("RGB")
            if img.width > 900:
                ratio = 900 / img.width
                img = img.resize((900, round(img.height * ratio)), Image.LANCZOS)
            img.save(PUBLIC / f"{slug}.jpg", "JPEG", quality=82, optimize=True)
            return
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2.0 * (attempt + 1))
    raise RuntimeError(f"téléchargement {slug}: {last}")


def main() -> None:
    PUBLIC.mkdir(parents=True, exist_ok=True)
    APP_DATA.mkdir(parents=True, exist_ok=True)
    cars_doc = json.loads((APP_DATA / "cars.json").read_text())
    by_id = {c["id"]: c for c in cars_doc["cars"]}
    existing: dict[str, dict] = {}
    if (APP_DATA / "photos.json").exists():
        for p in json.loads((APP_DATA / "photos.json").read_text()).get("photos", []):
            existing[p["slug"]] = p
    force = {"peugeot-2008", "fiat-500", "alfa-romeo-giulia"}
    keep = []
    todo = []
    for t in TARGETS:
        if t["slug"] in existing and (PUBLIC / f"{t['slug']}.jpg").exists() and t["slug"] not in force:
            keep.append(existing[t["slug"]])
        else:
            todo.append(t)

    resolved = []
    for t in todo:
        info = wiki_page_image(t["wiki"])
        if info is None:
            print("PAS D'IMAGE", t["slug"], t["wiki"])
            continue
        resolved.append({**t, **info})
        print(f"{t['slug']}: {info['filename']}")
        time.sleep(1.6)

    meta = commons_metadata([r["filename"] for r in resolved]) if resolved else {}
    fresh = []
    for r in resolved:
        m = meta.get(r["filename"])
        if not m or not m.get("author") or not m.get("license"):
            print("MÉTADONNÉES MANQUANTES", r["slug"], r["filename"])
            continue
        try:
            download_image(m["thumb"], r["slug"])
        except Exception as e:  # noqa: BLE001
            print("TÉLÉCHARGEMENT ÉCHEC", r["slug"], e)
            continue
        fresh.append({
            "slug": r["slug"],
            "carId": r["car"],
            "carName": by_id.get(r["car"], {}).get("name", ""),
            "label": r["label"],
            "file": f"/cars/{r['slug']}.jpg",
            "title": r["filename"],
            "wiki": f"https://{r['lang']}.wikipedia.org/wiki/{urllib.parse.quote(r['wiki'].replace(' ', '_'))}",
            "author": m["author"],
            "license": m["license"],
            "licenseUrl": m["licenseUrl"],
            "page": m["page"],
            "originalUrl": m["url"],
            "description": m["description"],
            "date": m["date"],
            "verified": False,
        })
        print(f"  ok {r['slug']} | {m['author'][:35]} | {m['license']}")
        time.sleep(1.0)

    photos = sorted(keep + fresh, key=lambda p: p["slug"])
    for c in cars_doc["cars"]:
        c["photo"] = None
    for p in photos:
        if p["carId"] in by_id:
            by_id[p["carId"]]["photo"] = p["file"]
    (APP_DATA / "photos.json").write_text(json.dumps({
        "source": "Wikimedia Commons (image principale de l'article Wikipédia)",
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "note": "Photos vérifiées à l'œil ; auteur et licence conservés.",
        "count": len(photos),
        "photos": photos,
    }, ensure_ascii=False, indent=1))
    (APP_DATA / "cars.json").write_text(json.dumps(cars_doc, ensure_ascii=False))
    print(f"{len(photos)} photos (nouvelles : {len(fresh)})")


if __name__ == "__main__":
    main()