#!/usr/bin/env python3
"""Recalcul indépendant du gain de la station (scénario 11) depuis un dump JSON de l'app."""
import json, math, statistics, sys

path = sys.argv[1] if len(sys.argv) > 1 else '/tmp/sc11_dump_final.json'
d = json.load(open(path))
p = d['profile']
route = p['workRoute']; line = route['geometry']
home = p['home']; work = p['destinations'][0]
litres = 30.0
conso = p['car']['consumption']
fuel_price = p['fuelPrice']
stations = d['stations'][0]['data']['data']['stations']

def dist_to_poly(lat, lon, line):
    lat0 = line[0][1]
    kx = 111.32 * math.cos(math.radians(lat0)); ky = 110.57
    px, py = lon * kx, lat * ky
    best = float('inf')
    for i in range(len(line) - 1):
        ax, ay = line[i][0] * kx, line[i][1] * ky
        bx, by = line[i + 1][0] * kx, line[i + 1][1] * ky
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        t = 0 if l2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
        best = min(best, math.hypot(px - (ax + t * dx), py - (ay + t * dy)))
    return best

rows = []
for s in stations:
    price = s['prices'].get('petrol')
    if price is None:
        continue
    detour = max(0.2, dist_to_poly(s['lat'], s['lon'], line) * 2 * 1.3)
    if detour <= 12:
        rows.append((s, price, detour))
corr = [r for r in rows if r[2] <= 8]
median = statistics.median([r[1] for r in corr])
best = None
for s, price, detour in rows:
    gain = litres * (median - price) - (detour * conso / 100) * fuel_price
    if best is None or gain > best[0]:
        best = (gain, s, price, detour)
gain, s, price, detour = best
saving = litres * (median - price)
detour_cost = detour * conso / 100 * fuel_price
print(f"route={route['km']} km source={route['source']} stations_candidates={len(rows)} corridor={len(corr)}")
print(f"median={median:.6f} station_price={price:.6f} detour_km={detour:.6f}")
print(f"saving={saving:.4f} detour_cost={detour_cost:.4f} gain={gain:.4f}")
print(f"address={s['address']}")
print(f"display: {litres:.0f} L x ({median:.4f} - {price:.3f}) = {saving:.2f} EUR; detour {detour:.2f} km x {conso} L/100 x {fuel_price:.2f} = {detour_cost:.2f} EUR; net {gain:.2f} EUR")
