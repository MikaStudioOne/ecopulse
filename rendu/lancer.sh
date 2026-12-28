#!/usr/bin/env bash
# EcoPulse — ouvre le téléphone virtuel avec l'app installée.
set -euo pipefail
SELF="$(readlink -f "${BASH_SOURCE[0]}")"
DIR="$(cd "$(dirname "$SELF")" && pwd)"
APK="$DIR/EcoPulse.apk"
export JAVA_HOME="$HOME/Android/jdk-21"
export ANDROID_HOME="$HOME/Android/sdk"
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
ADB="$ANDROID_HOME/platform-tools/adb"
EMULATOR="$ANDROID_HOME/emulator/emulator"

if [ ! -f "$APK" ]; then
  echo "APK introuvable : $APK" >&2
  exit 1
fi

"$ADB" start-server >/dev/null 2>&1 || true

booted() {
  [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]
}

if ! "$ADB" devices | grep -q '^emulator-'; then
  echo "Démarrage du téléphone virtuel EcoPulse…"
  ARGS=(-avd ecopulse36 -no-snapshot -no-audio -memory 2048 -cores 4 -gpu swiftshader_indirect)
  # Si aucune session graphique n'est disponible, on démarre sans fenêtre (les captures restent possibles via adb).
  if [ -z "${DISPLAY:-}" ] && [ -z "${WAYLAND_DISPLAY:-}" ]; then ARGS+=(-no-window); fi
  nohup "$EMULATOR" "${ARGS[@]}" >"$DIR/emulator.log" 2>&1 &
fi

echo "Attente du démarrage d'Android…"
"$ADB" wait-for-device
for _ in $(seq 1 120); do
  if booted; then break; fi
  sleep 2
done
if ! booted; then
  echo "Android n'a pas fini de démarrer. Voir $DIR/emulator.log" >&2
  exit 1
fi

# Réveiller / déverrouiller l'écran
"$ADB" shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
"$ADB" shell wm dismiss-keyguard >/dev/null 2>&1 || true
sleep 2

echo "Installation de l'application…"
if ! "$ADB" install -r "$APK" 2>&1 | tee /tmp/ecopulse-install.log | grep -q 'Success'; then
  echo "Échec de l'installation de l'APK :" >&2
  cat /tmp/ecopulse-install.log >&2
  exit 1
fi

"$ADB" shell am start -n org.ecopulse.app/.MainActivity >/dev/null
echo "EcoPulse est ouverte sur le téléphone virtuel."
