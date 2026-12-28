# EcoPulse

**Know your trips. See their CO₂. Cut what you can.**

EcoPulse is an offline-first web and Android app that turns your everyday trips into litres, euros
and tailpipe CO₂. A small model on the device predicts which of your next 7 days will be car days
and names the best day to leave the car. On Android it also detects trips by itself.

Built for **AI for Humanity 2026 — Sustainability track**.

**Try it:** [website](https://mikastudioone.github.io/ecopulse/) ·
[one-click browser demo](https://mikastudioone.github.io/ecopulse/app/?demo) ·
[Android APK](rendu/EcoPulse.apk) · [84 s demo video](rendu/demo.mp4)

| | |
|---|---|
| ![Next 7 days](rendu/galerie/1-next-7-days.png) | ![Leave home and it asks](rendu/galerie/2-leave-home.png) |
| ![Cheaper fuel, detour included](rendu/galerie/3-fuel-detour.png) | ![You, next to everyone else](rendu/galerie/4-world-forecast.png) |
| ![Threatened animals near you](rendu/galerie/5-nature.png) | ![Tested on 53 unknown drivers](rendu/galerie/6-ai-evaluation.png) |

## What it does

- **Your next 7 days** — a model running on the device estimates, day by day, how likely you are to
  drive, turns that into km and CO₂, and names the best day to act with the savings. It starts from
  the habits you declare and adjusts to your real trips.
- **Automatic trip detection (Android)** — leaving home asks where you are going; arriving confirms
  the trip even without an answer. Runs in a foreground service and restarts after a reboot if the
  user allows background location.
- **Fuel station with detour cost (France)** — finds the most profitable station on the route and
  subtracts the fuel and CO₂ the detour adds.
- **World** — your trips next to the average person in 218 countries, with a 5-year forecast and an
  80 % range.
- **Nature** — threatened animals (CR/EN/VU) observed near home (GBIF) and the Red List country index.
- **News** — climate, energy, transport and nature articles; monthly CO₂ and fuel budget alerts.
- **Settings and privacy** — French/English (other phone languages translated by ML Kit on Android),
  light/dark theme, thresholds, list of what leaves the device, delete all data. Demo mode uses
  made-up trips, labelled on every screen.

## Does the AI work?

Every model was measured on data it had never seen, against the simplest rule possible.

| Model | Tested on | Error | Simple rule | Difference |
|---|---|---|---|---|
| Car days next week | 53 unseen drivers | 1.25 days | 1.48 ("same as last week") | **−15.6 %** |
| Fuel price next week (E10) | last 52 weeks | 1.90 c | 2.53 c ("no change") | **−24.8 %** |
| Country CO₂ in 5 years | 2016–2025 | 0.627 t | 0.685 t ("no change") | **−8.5 %** |

What to know before trusting it: against each driver's own weekday habit the trip model is only
3.0 % better; for countries, "−5.5 % everywhere" already gets −6.7 %, so the network's edge is not
proven; the trip model learned from one US city (Ann Arbor, 2017–2018). Litres, costs, station gain
and calendar forecasts are plain arithmetic, not AI. Full protocol: `ia/train.py`, `ia/train_trips.py`,
`ia/metrics.json`, `ia/trip_metrics.json`.

## Test data and checks

All the data used to train and test the models is in the repository.

| Path | Content |
|---|---|
| `ia/data/` | cleaned datasets: CO₂ and energy panels (218 countries), weekly fuel prices, Vehicle Energy Dataset trips (day, km, minutes) |
| `ia/raw/` | raw downloads: ADEME Car Labelling, OWID CO₂ and energy, daily fuel prices, source metadata |
| `data/backup/` | dated offline backups used by the app when a live source fails |
| `ia/metrics.json`, `ia/trip_metrics.json` | every model number in this README and in the app |
| `app/tests/` | unit and equivalence tests (Vitest): calculations, holidays, DST, EV, fuel, Python ↔ TypeScript model match |
| `tests/verify_numbers.py` | independent recomputation of the published model and fuel numbers from the exported weights |
| `rendu/preuves/` | saved test outputs, reviews and Android scenario log |
| `rendu/captures/` | real screenshots: Android, browser variants, scenarios, review |

```bash
cd app && npx vitest run          # 44 tests, 7 files: all pass
python3 tests/verify_numbers.py   # recomputes model and fuel numbers: RESULT: ALL OK
```

## Build and run

```bash
export PATH="$HOME/Android/node-24/bin:$HOME/Android/jdk-21/bin:$HOME/Android/sdk/platform-tools:$PATH"
export JAVA_HOME="$HOME/Android/jdk-21" ANDROID_HOME="$HOME/Android/sdk"

cd app && npm install && npm run dev                    # web dev, http://127.0.0.1:5173
cd app && npm run build                                 # web build
python3 ia/fetch.py && python3 ia/train.py && python3 ia/build_embedded.py   # models
python3 ia/fetch_trips.py && python3 ia/train_trips.py  # trip model (176 MB download)
cd app && npx cap sync android && cd android && ./gradlew assembleDebug      # APK
rendu/lancer.sh                                         # emulator + install + open
```

Tested on an Android 16 emulator (API 36) with a debug APK compiled for API 37. The API 37 system
image crashed SurfaceFlinger on the build PC, so the app was not run on it. Browser flows were
tested with Playwright in French and English, light and dark: no console error, no horizontal
overflow.

## Responsible AI and limits

- **On the device:** trips, profile, settings and the models stay on the phone. What leaves it:
  searched addresses (Géoplateforme, Photon), route start/end (OSRM demo server), a route-centre
  point and radius for fuel prices (data.economie.gouv.fr), a box around home for species (GBIF),
  and news feeds. The app lists each one.
- **Limits:** models do not know causes (laws, crises); CO₂ is tailpipe only (electric cars count
  as 0); the car-day model learned from one US city; the APK was only tested on an emulator, not on
  a physical phone; **Force stop** in Android settings stops background detection.
- **Honesty:** the demo uses made-up trips, labelled on every screen; weak results are published
  next to the good ones; captures are real screenshots of the app.
- **AI wrote the code:** AI coding agents (Claude Code, Codex) wrote the app and trained the models,
  directed by a student who chose the problem, the features and the rules.

## Data sources

Vehicle Energy Dataset (Apache 2.0, `ia/data/ved_trips.csv`, day/km/minutes only), Our World in
Data (CO₂ and energy per capita, Red List Index), ADEME Car Labelling, data.gouv.fr, data.economie.gouv.fr
(live fuel prices), calendrier.api.gouv.fr and date.nager.at (holidays), GBIF, IUCN Red List,
OpenStreetMap contributors / OpenFreeMap, OSRM, Photon, Géoplateforme, Wikimedia Commons (27 car
photos with author and licence), Vert, The Conversation (CC BY-ND), Google ML Kit. Dates and
backups: `app/src/data/sources.json`, `data/backup/`.

## Deliverables (`rendu/`)

| File | Content |
|---|---|
| `rendu/EcoPulse.apk` | Android APK (80 MB, debug signature) |
| `rendu/site/` | complete site to host as is: landing page, web app and APK (built by `site/assembler.sh`) |
| `rendu/web/` | web app alone |
| `rendu/demo.mp4` | 84 s captioned video, English, no sound, filmed on an Android emulator |
| `rendu/DEVPOST.md` | Devpost submission text |
| `rendu/lancer.sh` | boots the emulator, installs the APK, opens EcoPulse |

## Repository layout

- `app/` — React + TypeScript + Vite app, Capacitor Android project, Java location/notification code
- `ia/` — data fetch and training scripts (Python + NumPy), datasets, metrics
- `data/` — dated backups and embedded sources used offline
- `tests/` — Python verification scripts
- `site/` — landing page source and site assembler
- `rendu/` — APK, web build, video, screenshots, proofs, reports
