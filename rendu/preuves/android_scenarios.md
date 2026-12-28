# Preuves Android — 12 scénarios (émulateur API 36, APK final `rendu/EcoPulse.apk`)

Émulateur `ecopulse36` (Android 16 / API 36, image `google_apis;x86_64`, 2 Go RAM, 4 cœurs),
pilotes : `adb emu geo fix <lon> <lat>`, `adb shell input tap`, `uiautomator`, CDP WebView pour lire
l'état. Les captures sont dans `rendu/captures/scenarios/` et `rendu/captures/android/`.

| # | Scénario | Manipulation | Résultat observé | Capture |
|---|---|---|---|---|
| 1 | Première ouverture et installation complète, sans aide | `pm clear`, lancement, 4 étapes (voiture, lieux, habitudes, permissions), autorisations localisation + notifications + arrière-plan via les dialogues système, « Terminer l’installation » | Installation française auto (locale fr-FR), Clio 67 ch 5,7 L/100, Versailles → La Défense 18,0 km / 24 min (OSRM), 178 jours travaillés 2027, permissions toutes accordées, service `ZoneService isForeground=true`, config native avec calendrier | `01_splash.png`, `01_setup.png`, `01_permissions.png`, `01_main.png` |
| 2 | Départ un mardi à 8 h → « Oui, en voiture » → arrivée au travail → trajet confirmé | Date réglée au mardi 29/12/2026 08:00 ; app balayée des récents ; `geo fix` 48.84, 2.17 (sortie zone 150 m) ; notification ; tap « Oui, en voiture » ; `geo fix` 48.8924, 2.2369 | Notification « Tu vas au travail ? » avec 3 boutons ; provisoire « En voiture · 18,0 km · 2,32 kg CO₂ » ; notification « Trajet confirmé · Travail · 18,0 km · 2,32 kg CO₂ » ; événement `trip` mode car, 18 km ; app ouverte : trajet dans la liste, 2,32 kg | `02_ask.png`, `02_confirm.png`, `02_main.png` |
| 3 | Même départ, sans réponse → l’arrivée suffit | Sortie de zone à 48.84, 2.17 sans taper de bouton puis `geo fix` destination | « Tu vas au travail ? » affichée ; aucune réponse ; à l’arrivée : « Trajet confirmé · Travail · 18,0 km · 2,32 kg CO₂ » ; événement `trip` avec `confirmedBy: arrival` | `03_confirm.png` |
| 4 | Même direction, mais arrêt ailleurs → « tu es allé où ? », aucun trajet travail compté | Sortie de zone, déplacement au point intermédiaire (48.84, 2.17), attente 190 s | Notification « Tu es allé où ? » : « Tu t’es arrêté hors de tes lieux enregistrés. Aucun trajet domicile–travail n’est compté. » ; événement `unresolved` (`reason: stopped`) ; aucun événement `trip` ; `dayTrips=0` | `04_where.png` |
| 5 | « À pied » → 0 kg | Sortie de zone, tap « À pied », arrivée destination | Provisoire « À pied · 0 kg CO₂ » ; confirmation « Travail · à pied · 0 kg CO₂ » ; événement `trip` `mode: walk`, `co2: 0`, `litres: 0` ; app : trajet 0 kg | `05_walk_confirm.png`, `05_main.png` |
| 6 | Départ le dimanche et un jour férié → « Tu vas où ? », alerte en kg | Date dimanche 27/12/2026 10:00 (puis vendredi 1/1/2027 09:00), sortie de zone, tap « En voiture » | Titre « Tu vas où ? » avec « En voiture / À pied / Autre » ; alerte « Au-dessus de ta base du jour · Alerte : 2,32 kg aujourd’hui, alors que ta base est de 0 kg (dimanche, jour férié ou télétravail). » ; événement `alert` `zeroBase:true`, `baselineKg:0` ; bannière dans l’app | `06_sunday_ask.png`, `06_sunday_alert.png`, `06_holiday_ask.png`, `06_holiday_alert.png`, `06_app_alert.png` |
| 7 | Sortie de quelques mètres → aucune notification | `geo fix` à 24 m du domicile (48.80512, 2.1204) après état `atHome:true`, attente 8 s | Seule la notification permanente du service (id 2000) ; aucune notification id 1001 ; `pending:null`, `atHome:true` | `07_no_notif.png` |
| 8 | App balayée, puis téléphone redémarré → la détection marche encore | App balayée, `adb reboot`, attente ~85 s, `geo fix` sortie de zone sans rouvrir l’app | `ZoneService isForeground=true` redémarré par l’alarme exacte (journal `Background started FGS … code:ALARM_MANAGER_WHILE_IDLE`) ; notification « Tu vas au travail ? » après le déplacement ; permission arrière-plan requise | `08_after_reboot.png` |
| 9 | Localisation refusée → l’app reste utilisable et l’explique | `pm clear`, installation, refus de la localisation (« Don’t allow »), notifications autorisées, fin d’installation | Étape 4 : bandeau « Localisation refusée … l’app reste utilisable : ajoute tes trajets à la main… » ; écran Mes trajets fonctionne (4,64 kg prévus) ; ajout manuel 2×8 km = 16 km OK ; Réglages : « Sans localisation, pas de détection de zones » ; aucun `ZoneService` lancé | `09_setup_denied.png`, `09_main_usable.png`, `09_settings.png` |
| 10 | Mode avion → aucun écran cassé, date des données affichée | `cmd connectivity airplane-mode enable`, relance de l’app, parcours Carte, Monde, Vivant, Actus, Réglages | Carte : « Fond de carte indisponible · Tu es hors ligne… », station de secours « Gain net : 3,45 € », source « Données de secours … · 24/12/2026 · hors ligne » ; Monde : données embarquées + date ; Vivant : secours GBIF daté 24/12/2026 (18 espèces) ; Actus : date de dernière mise à jour ; aucun crash | `10_home_offline.png`, `10_map_offline.png`, `10_world_offline.png`, `10_nature_backup.png`, `10_news_offline.png` |
| 11 | Station rentable sur un trajet public (Versailles → La Défense), gain recalculé à la main | Carte en ligne, 30 L, essence E10 | 71 rue des Chantiers, Versailles : prix 1,836 €/L ; médiane 1,9235 €/L ; détour 3,64 km ; 30 × (1,9235 − 1,836) = 2,62 € ; détour 3,64 × 5,7/100 × 1,87 = 0,39 € ; **gain net 2,24 €** (recalcul indépendant Python : 2,625 − 0,3883 = 2,2367 €) | `11_station.png`, preuve `recalc_station.txt` |
| 12 | Téléphone en anglais, puis en espagnol → textes corrects et chiffres intacts | Locale système en-US, profil Auto → anglais ; puis `system_locales es-ES`, relance, ML Kit | Anglais : « MY TRIPS », « Litres, cost and CO₂ of your trips », 4.64, 36, 2.1, 3.80 ; espagnol : « MIS VIAJES », « Configuración », « Traducción automática (ML Kit) · ES », « Litros, costo y CO₂ de tus viajes », « JUE, 24 DIC 2026 », 4.64, 36, 2.1, 3.80, « EcoPulse » et « CO₂ » protégés | `12_english.png`, `12_spanish.png` |

## Preuves complémentaires

- **Récap du soir** : `am broadcast -n org.ecopulse.app/.ZoneReceiver -a org.ecopulse.app.action.EVENING_RECAP`
  après un trajet confirmé → notification « Voici ta journée, c’est juste ? · 1 trajet · 18,0 km · 2,32 kg CO₂ » ;
  bannière équivalente dans l’app à l’ouverture (`recap_notification.png`, `recap_app.png`).
- **Calendrier natif dynamique** : config synchronisée un mardi (base 4,64 kg) puis date passée au
  dimanche 3/1/2027 **sans rouvrir l’app** → « Tu vas où ? » et alerte base 0 kg : le natif recalcule
  jour travaillé / base depuis le calendrier transmis.
- **Alertes de seuil (Actus)** : seuils réglés à 1 kg et 1 € → bandeau « Alerte de seuil · Tu
  dépasses tes deux seuils… », badge « seuil dépassé » (`alertes_seuil_actus.png`).
- **Mode avion** : dates des sources visibles ; aucune valeur inventée.
- **Lancer depuis zéro** : app désinstallée, émulateur éteint, `rendu/lancer.sh` → démarrage 34 s,
  installation, écran d’installation frais en français (`rendu/preuves/lancer_depuis_zero.txt`).
- **Icône et écran de démarrage** : `icone_ecopulse.png`, feuille crème sur fond vert (splash
  `01_splash.png`) ; entrées `.desktop` dans le menu et sur le bureau.
- **Limite connue** : « Forcer l’arrêt » dans les réglages Android tue le service (comportement
  Android, écrit dans l’app et le rapport). Le mode « arrêt ailleurs » a été testé par attente de
  190 s ; la branche « délai dépassé » (durée prévue + 15 min) a été déclenchée par un saut d’horloge
  de 5 jours (événement `unresolved` `reason: timeout`) mais n’a pas été attendue 39 min en direct.
