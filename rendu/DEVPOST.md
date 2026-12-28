# Devpost submission — EcoPulse

## Title

**EcoPulse — know your next car days before you drive them**

## Tagline

An on-device AI predicts your next 7 days of driving and shows the one day where leaving the car would cut the most CO₂.

## Track

Sustainability

## Links

- Site, with a one-click browser demo and the Android download: https://mikastudioone.github.io/ecopulse/
- Code: https://github.com/MikaStudioOne/ecopulse
- Video file: [demo.mp4](demo.mp4)

## Inspiration

Carbon calculators ask for your year and hand you a number. By then the driving is done. The useful
moment is earlier: on Sunday, knowing that Monday will probably be a car day, while you can still
share the ride or stay home.

## What it does

- **Your next 7 days.** A model running on your device estimates, day by day, how likely you are to
  drive. EcoPulse turns that into kilometres and CO₂, then names the best day to act and what you
  would save. It starts from the habits you declare and adjusts to your real trips.
- **It notices trips by itself (Android).** Leave home and it asks where you are going. Arrive and
  the trip is confirmed, even if you did not answer.
- **It counts what a detour costs.** It finds the cheapest worthwhile fuel station on your route
  (France only), subtracts the fuel burnt to get there, and shows how much CO₂ the detour adds.
- **It gives scale.** Your trips next to the average person in 218 countries, with a 2030 forecast,
  and threatened species observed near your home.

## Intended impact

Move the decision to before the drive: one concrete day, with the CO₂ and money a different choice
would save. I have not yet measured whether it changes real behaviour.

## How I built it

React, TypeScript and Vite for the app, Capacitor and custom Java for Android detection, MapLibre
for the map. Three small models are trained in Python with NumPy only, exported to JSON, and run on
the device: a logistic regression for car days, an ensemble of five small neural networks for
country CO₂, and a linear regression for fuel prices. Tests check that the Python models and the app
give the same answers. On Android, Google ML Kit translates the interface for phones set to another
language than French or English.

**Who did what (use of generative AI).** I chose the problem, the features and the rules: no
invented numbers, trips stay on the device, limits shown in the app. AI coding agents (Claude Code
and Codex) wrote the code, trained the models, made the demo video and drafted this description,
under my direction.

## Does the AI work?

Each model was measured on data it had never seen, against the simplest rule I could think of.

| Model | Tested on | Error | Simple rule | Difference |
|---|---|---|---|---|
| Car days next week | 53 unseen drivers | 1.25 days | 1.48 ("same as last week") | **−15.6 %** |
| Fuel price next week (E10) | last 52 weeks | 1.90 c | 2.53 c ("no change") | **−24.8 %** |
| Country CO₂ in 5 years | 2016–2025 | 0.627 t | 0.685 t ("no change") | **−8.5 %** |

I also looked for reasons to doubt these numbers:

- Against a stronger rule, your own average for each weekday, the trip model is only 3.0 % better.
- For countries, "−5.5 % everywhere" already gets −6.7 %. The network's extra edge is too small to
  be sure it is real.
- The 80 % range for countries held 81.4 % of the time on test years.

## Challenges

- **People are less regular than expected.** Small neural networks for trips did no better than a
  14-input logistic regression, so the simple model stayed.
- **Android stops background apps.** Detection runs in a foreground service and restarts after a
  reboot through an exact alarm, if the user allows background location.
- **The first uncertainty range was wrong.** It added the same margin to every country, which gave
  negative emissions to small ones. It is now proportional to the country's level.

## Accomplishments

- A web app and an Android app that both work, with a one-click demo and no account.
- Every published model number can be recomputed from the exported weights with a script in the
  repository.
- The weak results are published next to the good ones.

## What I learned

Comparing with "nothing changes" is too easy. A second, smarter baseline changed what I claim.

## Responsible AI

- **Privacy.** Trips and models stay on the device. Some location data does go out to make the maps
  work: searched addresses, route start and end points, the route centre for fuel prices, and an
  area of about 50 km around home for species. The app lists each one.
- **Bias.** The trip model learned from one US city (Ann Arbor, 2017–2018), so it can be wrong for
  other ways of life. It predicts whether you drive; distances are your own.
- **Limits.** The models do not know causes such as strikes, laws or crises. CO₂ is tailpipe only:
  electric cars count as 0, and the app says this leaves out manufacturing and electricity.
- **Honesty of the demo.** The demo uses made-up trips, labelled on every screen. Android detection
  was tested on an emulator, not on a physical phone.

## What's next

Testing with real drivers on real phones, training on trips from more countries, and adding public
transport options for the suggested day.

## Data and credits

Vehicle Energy Dataset (Apache 2.0), Our World in Data, ADEME Car Labelling, data.gouv.fr,
data.economie.gouv.fr, calendrier.api.gouv.fr, date.nager.at, GBIF and the IUCN Red List,
© OpenStreetMap contributors, OpenFreeMap, OSRM, Photon, Géoplateforme, Wikimedia Commons (car
photos, authors and licences listed in the app), Vert, The Conversation (CC BY-ND). Libraries:
React, Vite, Capacitor, MapLibre, Google ML Kit.
