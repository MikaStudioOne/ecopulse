#!/usr/bin/env bash
# Assemble le site complet dans rendu/site : page d'accueil + app web + APK. Ne publie rien.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
OUT=rendu/site
[ -f rendu/EcoPulse.apk ] && [ -f rendu/web/index.html ] || { echo "Il manque rendu/EcoPulse.apk ou rendu/web/" >&2; exit 1; }
rm -rf "$OUT"
mkdir -p "$OUT/app" "$OUT/img"
cp -r rendu/web/. "$OUT/app/"
cp site/img/* "$OUT/img/"
cp rendu/EcoPulse.apk "$OUT/"
mb=$(( ($(stat -c %s rendu/EcoPulse.apk) + 500000) / 1000000 ))
sha=$(sha256sum rendu/EcoPulse.apk | cut -d' ' -f1)
sed -e "s/__APK_MB__/$mb/" -e "s/__APK_SHA__/$sha/" site/index.html > "$OUT/index.html"
echo "Site prêt : $OUT ($(du -sh "$OUT" | cut -f1))"
echo "Pour le voir : python3 -m http.server 8080 -d $OUT   puis http://127.0.0.1:8080"
