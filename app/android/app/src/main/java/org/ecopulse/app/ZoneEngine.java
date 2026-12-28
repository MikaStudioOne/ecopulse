package org.ecopulse.app;

import android.content.Context;
import android.location.Location;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Machine à états des zones : sortie domicile, arrivée, arrêt ailleurs, base, récap. */
public final class ZoneEngine {
    private ZoneEngine() {}

    private static int weekday(long ms) {
        java.util.Calendar cal = java.util.Calendar.getInstance();
        cal.setTimeInMillis(ms);
        return cal.get(java.util.Calendar.DAY_OF_WEEK) - 1; // 0 = dimanche, comme en JS
    }

    private static boolean arrayHasString(org.json.JSONArray arr, String val) {
        if (arr == null) return false;
        for (int i = 0; i < arr.length(); i++) {
            if (val.equals(arr.optString(i))) return true;
        }
        return false;
    }

    private static boolean arrayHasInt(org.json.JSONArray arr, int val) {
        if (arr == null) return false;
        for (int i = 0; i < arr.length(); i++) {
            if (arr.optInt(i, -99) == val) return true;
        }
        return false;
    }

    private static boolean isOffDate(JSONObject cfg, long now) {
        int wd = weekday(now);
        String day = NativeStore.todayKey(now);
        JSONArray work = cfg.optJSONArray("workdays");
        if (work != null && !arrayHasInt(work, wd)) return true;
        if (arrayHasInt(cfg.optJSONArray("remoteDays"), wd)) return true;
        if (arrayHasString(cfg.optJSONArray("holidays"), day)) return true;
        if (arrayHasString(cfg.optJSONArray("leaveDates"), day)) return true;
        return false;
    }

    /** Jour travaillé réel d'après le calendrier transmis (week-ends, fériés, congés, télétravail exclus). */
    public static boolean isWorkdayToday(JSONObject cfg, long now) {
        boolean hasCalendar = cfg.has("workdays") || cfg.has("holidays") || cfg.has("leaveDates") || cfg.has("remoteDays");
        if (!hasCalendar) return cfg.optBoolean("isWorkdayToday", true);
        return !isOffDate(cfg, now);
    }

    /** Base du jour recalculée par le natif : 0 hors jour travaillé, sinon valeur du jour de la semaine. */
    public static double baselineToday(JSONObject cfg, long now) {
        if (cfg.has("baseByWeekday")) {
            if (isOffDate(cfg, now)) return 0.0;
            JSONArray arr = cfg.optJSONArray("baseByWeekday");
            if (arr != null) return arr.optDouble(weekday(now), 0.0);
            return 0.0;
        }
        return cfg.optDouble("baselineKg", 0.0);
    }

    private static JSONObject home(JSONObject cfg) throws JSONException {
        return cfg.optJSONObject("home");
    }

    private static double hLat(JSONObject cfg) throws JSONException {
        JSONObject h = home(cfg);
        return h == null ? Double.NaN : h.optDouble("lat", Double.NaN);
    }

    private static double hLon(JSONObject cfg) throws JSONException {
        JSONObject h = home(cfg);
        return h == null ? Double.NaN : h.optDouble("lon", Double.NaN);
    }

    private static double hRadius(JSONObject cfg) throws JSONException {
        JSONObject h = home(cfg);
        return h == null ? 150.0 : h.optDouble("radius", 150.0);
    }

    private static JSONObject findDest(JSONObject cfg, String id) throws JSONException {
        JSONArray arr = cfg.optJSONArray("destinations");
        if (arr == null) return null;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject d = arr.optJSONObject(i);
            if (d != null && id != null && id.equals(d.optString("id"))) return d;
        }
        return null;
    }

    private static String primaryId(JSONObject cfg) throws JSONException {
        String p = cfg.optString("primaryDestId", "");
        if (!p.isEmpty()) return p;
        JSONArray arr = cfg.optJSONArray("destinations");
        if (arr != null && arr.length() > 0) {
            JSONObject d = arr.optJSONObject(0);
            if (d != null) return d.optString("id", "");
        }
        return "";
    }

    private static JSONObject nearestDest(JSONObject cfg, double lat, double lon, double extra) throws JSONException {
        JSONArray arr = cfg.optJSONArray("destinations");
        if (arr == null) return null;
        JSONObject best = null;
        double bestDist = Double.MAX_VALUE;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject d = arr.optJSONObject(i);
            if (d == null) continue;
            double dist = NativeStore.haversine(lat, lon, d.optDouble("lat"), d.optDouble("lon"));
            if (dist <= d.optDouble("radius", 150.0) + extra && dist < bestDist) {
                bestDist = dist;
                best = d;
            }
        }
        return best;
    }

    private static void ensureDay(JSONObject state, long now) throws JSONException {
        String today = NativeStore.todayKey(now);
        if (!today.equals(state.optString("day", ""))) {
            state.put("day", today);
            state.put("dayCo2", 0.0);
            state.put("dayKm", 0.0);
            state.put("dayTrips", 0);
            state.put("alerted", false);
        }
    }

    private static double tripCo2(JSONObject cfg, String mode, double km) throws JSONException {
        if (!"car".equals(mode)) return 0.0;
        return km * cfg.optDouble("kgPerKm", 0.0);
    }

    private static double tripLitres(JSONObject cfg, String mode, double km) throws JSONException {
        if (!"car".equals(mode)) return 0.0;
        return km * cfg.optDouble("lPer100", 0.0) / 100.0;
    }

    private static double journeyKm(JSONObject cfg, JSONObject dest) throws JSONException {
        String pid = primaryId(cfg);
        if (dest != null && pid.equals(dest.optString("id"))) {
            double workKm = cfg.optDouble("workKm", 0.0);
            if (workKm > 0) return workKm;
        }
        if (dest == null) return 0.0;
        double km = NativeStore.haversine(hLat(cfg), hLon(cfg),
                dest.optDouble("lat"), dest.optDouble("lon")) * 1.3 / 1000.0;
        return Math.round(km * 100.0) / 100.0;
    }

    private static void checkAlert(Context c, JSONObject cfg, JSONObject state) throws JSONException {
        if (state.optBoolean("alerted", false)) return;
        long now = System.currentTimeMillis();
        double base = baselineToday(cfg, now);
        double pct = cfg.optDouble("thresholdPct", 100.0);
        double total = state.optDouble("dayCo2", 0.0);
        boolean zeroBase = base <= 0;
        boolean over = zeroBase ? total > 0.000001 : total > base * pct / 100.0 + 1e-9;
        if (over) {
            state.put("alerted", true);
            JSONObject ev = new JSONObject();
            ev.put("type", "alert");
            ev.put("scope", "day");
            ev.put("totalKg", total);
            ev.put("baselineKg", base);
            ev.put("zeroBase", zeroBase);
            ev.put("at", now);
            NativeStore.addEvent(c, ev);
            Notifier.showAlert(c, cfg, total, base, zeroBase);
        }
    }

    private static void savePending(Context c, JSONObject cfg, JSONObject state, JSONObject pending) throws JSONException {
        try {
            if (pending == null) state.remove("pending");
            else state.put("pending", pending);
        } catch (JSONException ignored) {
        }
        NativeStore.setState(c, state);
    }

    /** Traite une position. Appelé par le service toutes les 2 s. */
    public static synchronized void processLocation(Context c, Location loc, JSONObject cfg) throws JSONException {
        if (loc == null) return;
        if (Double.isNaN(hLat(cfg)) || Double.isNaN(hLon(cfg))) return;
        long now = System.currentTimeMillis();
        double lat = loc.getLatitude();
        double lon = loc.getLongitude();
        JSONObject state = NativeStore.getState(c);
        String prevDay = state.optString("day", "");
        ensureDay(state, now);
        if (!prevDay.isEmpty() && !prevDay.equals(state.optString("day"))) {
            Notifier.cancel(c, Notifier.ID_ASK);
        }
        boolean wasHome = state.has("atHome") && state.optBoolean("atHome", false);
        double distHome = NativeStore.haversine(lat, lon, hLat(cfg), hLon(cfg));
        double homeRadius = hRadius(cfg);
        JSONObject nearDest = nearestDest(cfg, lat, lon, 0.0);
        JSONObject pending = state.optJSONObject("pending");
        if (pending == null) {
            try {
                state.put("pending", JSONObject.NULL);
            } catch (JSONException ignored) {
            }
        }
        boolean hasPending = state.has("pending") && !state.isNull("pending");

        // Premier point : on s'arme seulement si on est à la maison.
        if (!state.has("atHome")) {
            state.put("atHome", distHome <= homeRadius);
        }

        if (!wasHome && state.optBoolean("atHome", false) == false && !state.has("atDest") && !hasPending) {
            // Rien à faire, on n'est pas à la maison et aucun trajet n'est en cours.
        }

        // Entrée dans une destination.
        if (nearDest != null && hasPending) {
            JSONObject p = state.optJSONObject("pending");
            if (p != null && !p.optBoolean("whereAsked", false)) {
                arriveDest(c, cfg, state, p, nearDest, now);
                pending = null;
                hasPending = false;
            }
        } else if (nearDest != null) {
            if (!state.has("atDest") || state.isNull("atDest") || !nearDest.optString("id").equals(state.optString("atDest"))) {
                // Nouvelle arrivée sur un lieu sans trajet en cours (ex. service redémarré) : rien à compter.
            }
        }

        // Entrée à la maison.
        if (distHome <= homeRadius) {
            boolean entering = !state.optBoolean("atHome", false);
            if (entering) {
                onArriveHome(c, cfg, state, now);
            }
            // Si un trajet en cours existe alors qu'on est déjà à la maison, on l'annule (demi-tour).
            if (hasPending) {
                JSONObject p = state.optJSONObject("pending");
                if (p != null && !p.optBoolean("whereAsked", false)) {
                    cancelProvisional(c, p);
                    Notifier.cancel(c, Notifier.ID_ASK);
                }
                savePending(c, cfg, state, null);
                hasPending = false;
            }
            state.put("atHome", true);
            state.remove("atDest");
            state.remove("stationarySince");
            state.remove("stationaryLat");
            state.remove("stationaryLon");
            NativeStore.setState(c, state);
            return;
        }

        // Sortie de la zone domicile.
        if (state.optBoolean("atHome", false) && distHome > homeRadius) {
            state.put("atHome", false);
            if (!hasPending) {
                JSONObject p = new JSONObject();
                p.put("exitAt", now);
                p.put("mode", "");
                p.put("answered", false);
                p.put("whereAsked", false);
                p.put("pendingId", "p-" + now);
                p.put("provisionalCo2", 0.0);
                state.put("pending", p);
                hasPending = true;
                try {
                    JSONObject ev = new JSONObject();
                    ev.put("type", "asked");
                    ev.put("pendingId", "p-" + now);
                    ev.put("at", now);
                    NativeStore.addEvent(c, ev);
                } catch (JSONException ignored) {
                }
                JSONObject destsInfo = new JSONObject();
                boolean workday = isWorkdayToday(cfg, now);
                if (!workday) {
                    JSONArray arr = cfg.optJSONArray("destinations");
                    StringBuilder sb = new StringBuilder();
                    if (arr != null) {
                        for (int i = 0; i < arr.length() && i < 2; i++) {
                            JSONObject d = arr.optJSONObject(i);
                            if (d != null) {
                                if (sb.length() > 0) sb.append(", ");
                                sb.append(d.optString("name", d.optString("id", "")));
                            }
                        }
                    }
                    destsInfo.put("usualText", sb.toString());
                }
                Notifier.showAsk(c, cfg, workday, destsInfo);
                ZoneReceiver.scheduleTimeout(c, now + timeoutMs(cfg));
            }
            NativeStore.setState(c, state);
        }

        // Sortie de la destination après une arrivée : arme le retour.
        if (nearDest == null && state.has("atDest") && !state.isNull("atDest")) {
            String atDestId = state.optString("atDest", "");
            JSONObject d = findDest(cfg, atDestId);
            if (d != null) {
                double dist = NativeStore.haversine(lat, lon, d.optDouble("lat"), d.optDouble("lon"));
                if (dist > d.optDouble("radius", 150.0)) {
                    JSONObject ret = new JSONObject();
                    ret.put("destId", atDestId);
                    ret.put("exitAt", now);
                    ret.put("mode", state.optString("lastMode", "car"));
                    state.put("return", ret);
                    state.remove("atDest");
                }
            }
        }

        // Un trajet est en cours : arrêt ailleurs ou délai dépassé.
        if (hasPending) {
            JSONObject p = state.optJSONObject("pending");
            if (p != null && !p.optBoolean("whereAsked", false)) {
                double extra = 150.0;
                boolean farFromAll = distHome > homeRadius + extra;
                JSONArray arr = cfg.optJSONArray("destinations");
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject d = arr.optJSONObject(i);
                        if (d == null) continue;
                        double dist = NativeStore.haversine(lat, lon, d.optDouble("lat"), d.optDouble("lon"));
                        if (dist <= d.optDouble("radius", 150.0) + extra) {
                            farFromAll = false;
                            break;
                        }
                    }
                }
                if (farFromAll) {
                    double slat = state.optDouble("stationaryLat", Double.NaN);
                    double slon = state.optDouble("stationaryLon", Double.NaN);
                    if (Double.isNaN(slat) || NativeStore.haversine(lat, lon, slat, slon) > 40.0) {
                        state.put("stationaryLat", lat);
                        state.put("stationaryLon", lon);
                        state.put("stationarySince", now);
                    } else {
                        long since = state.optLong("stationarySince", now);
                        long stopMs = (long) (cfg.optDouble("stopSeconds", 180.0) * 1000.0);
                        if (now - since >= stopMs) {
                            triggerWhere(c, cfg, state, false, now);
                        }
                    }
                } else {
                    state.remove("stationarySince");
                    state.remove("stationaryLat");
                    state.remove("stationaryLon");
                }
                // Délai dépassé.
                if (state.has("pending") && !state.isNull("pending")) {
                    JSONObject p2 = state.optJSONObject("pending");
                    if (p2 != null && !p2.optBoolean("whereAsked", false)) {
                        long exitAt = p2.optLong("exitAt", now);
                        if (now - exitAt > timeoutMs(cfg)) {
                            triggerWhere(c, cfg, state, true, now);
                        }
                    }
                }
            }
        }

        // Retour à domicile depuis une destination.
        if (distHome <= homeRadius) {
            // géré plus haut
        }

        state.put("lastLat", lat);
        state.put("lastLon", lon);
        NativeStore.setState(c, state);
    }

    private static long timeoutMs(JSONObject cfg) throws JSONException {
        if (cfg.has("expectedMinutes")) {
            return (long) ((cfg.optDouble("expectedMinutes", 30.0) + 15.0) * 60000.0);
        }
        double km = cfg.optDouble("workKm", 5.0);
        double minutes = km / 25.0 * 60.0 + 10.0;
        return (long) ((minutes + 15.0) * 60000.0);
    }

    private static void cancelProvisional(Context c, JSONObject p) throws JSONException {
        String pid = p.optString("pendingId", "");
        if (!pid.isEmpty()) {
            try {
                JSONObject patch = new JSONObject();
                patch.put("cancelled", true);
                NativeStore.updateEvent(c, "pending-" + pid, patch);
            } catch (JSONException ignored) {
            }
        }
    }

    private static void onArriveHome(Context c, JSONObject cfg, JSONObject state, long now) throws JSONException {
        JSONObject ret = state.optJSONObject("return");
        if (ret != null) {
            String destId = ret.optString("destId", "");
            JSONObject d = findDest(cfg, destId);
            String mode = ret.optString("mode", "car");
            double km = d != null ? journeyKm(cfg, d) : 0.0;
            double litres = tripLitres(cfg, mode, km);
            double co2 = tripCo2(cfg, mode, km);
            double cost = litres * cfg.optDouble("fuelPrice", 0.0);
            try {
                JSONObject ev = new JSONObject();
                ev.put("type", "trip");
                ev.put("source", "native");
                ev.put("leg", "return");
                ev.put("destId", destId);
                ev.put("destName", d != null ? d.optString("name", destId) : destId);
                ev.put("mode", mode);
                ev.put("km", km);
                ev.put("litres", litres);
                ev.put("co2", co2);
                ev.put("cost", cost);
                ev.put("at", now);
                ev.put("pendingId", "p-" + ret.optLong("exitAt", now) + "-return");
                NativeStore.addEvent(c, ev);
                state.put("dayCo2", state.optDouble("dayCo2", 0.0) + co2);
                state.put("dayKm", state.optDouble("dayKm", 0.0) + km);
                state.put("dayTrips", state.optInt("dayTrips", 0) + 1);
                state.remove("return");
                checkAlert(c, cfg, state);
            } catch (JSONException ignored) {
            }
        }
    }

    private static void arriveDest(Context c, JSONObject cfg, JSONObject state, JSONObject p, JSONObject dest, long now) throws JSONException {
        String mode = p.optString("mode", "");
        boolean answered = p.optBoolean("answered", false);
        if (mode.isEmpty()) mode = "car";
        double km = journeyKm(cfg, dest);
        double litres = tripLitres(cfg, mode, km);
        double co2 = tripCo2(cfg, mode, km);
        double cost = litres * cfg.optDouble("fuelPrice", 0.0);
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", "trip");
            ev.put("source", "native");
            ev.put("leg", "outbound");
            ev.put("destId", dest.optString("id", ""));
            ev.put("destName", dest.optString("name", dest.optString("id", "")));
            ev.put("mode", mode);
            ev.put("km", km);
            ev.put("litres", litres);
            ev.put("co2", co2);
            ev.put("cost", cost);
            ev.put("at", now);
            ev.put("pendingId", p.optString("pendingId", ""));
            ev.put("confirmedBy", answered ? "answer" : "arrival");
            NativeStore.addEvent(c, ev);
            state.put("dayCo2", state.optDouble("dayCo2", 0.0) + co2);
            state.put("dayKm", state.optDouble("dayKm", 0.0) + km);
            state.put("dayTrips", state.optInt("dayTrips", 0) + 1);
            state.put("lastMode", mode);
            state.put("atDest", dest.optString("id", ""));
            state.remove("pending");
            state.remove("stationarySince");
            state.remove("stationaryLat");
            state.remove("stationaryLon");
            Notifier.cancel(c, Notifier.ID_ASK);
            Notifier.showConfirm(c, cfg, dest.optString("name", dest.optString("id", "")), km, co2, mode);
            checkAlert(c, cfg, state);
        } catch (JSONException ignored) {
        }
    }

    /** Réponse à la notification de départ. */
    public static synchronized void answer(Context c, String answer) throws JSONException {
        JSONObject cfg = NativeStore.getConfig(c);
        long now = System.currentTimeMillis();
        JSONObject state = NativeStore.getState(c);
        ensureDay(state, now);
        JSONObject p = state.optJSONObject("pending");
        if (p == null || p.optBoolean("whereAsked", false)) return;
        try {
            p.put("mode", answer);
            p.put("answered", true);
            state.put("pending", p);
            String pid = p.optString("pendingId", "p-" + p.optLong("exitAt", now));
            JSONObject dest = findDest(cfg, primaryId(cfg));
            double km = dest != null ? journeyKm(cfg, dest) : cfg.optDouble("workKm", 0.0);
            if (!"work".equals(cfg.optString("primaryKind", "work")) && dest == null) km = 0.0;
            double litres = tripLitres(cfg, answer, km);
            double co2 = tripCo2(cfg, answer, km);
            double cost = litres * cfg.optDouble("fuelPrice", 0.0);
            JSONObject ev = new JSONObject();
            ev.put("id", "pending-" + pid);
            ev.put("type", "provisional");
            ev.put("pendingId", pid);
            ev.put("mode", answer);
            ev.put("destId", dest != null ? dest.optString("id", "") : "");
            ev.put("km", km);
            ev.put("litres", litres);
            ev.put("co2", co2);
            ev.put("cost", cost);
            ev.put("at", p.optLong("exitAt", now));
            ev.put("answeredAt", now);
            NativeStore.addEvent(c, ev);
            p.put("provisionalCo2", co2);
            Notifier.cancel(c, Notifier.ID_ASK);
            Notifier.showProvisional(c, cfg, answer, km, co2);
            double total = state.optDouble("dayCo2", 0.0) + co2;
            double base = baselineToday(cfg, now);
            boolean zeroBase = base <= 0;
            double pct = cfg.optDouble("thresholdPct", 100.0);
            boolean over = zeroBase ? total > 0.000001 : total > base * pct / 100.0 + 1e-9;
            if (over && !state.optBoolean("alerted", false)) {
                state.put("alerted", true);
                JSONObject aev = new JSONObject();
                aev.put("type", "alert");
                aev.put("scope", "day");
                aev.put("totalKg", total);
                aev.put("baselineKg", base);
                aev.put("zeroBase", zeroBase);
                aev.put("at", now);
                NativeStore.addEvent(c, aev);
                Notifier.showAlert(c, cfg, total, base, zeroBase);
            }
            NativeStore.setState(c, state);
        } catch (JSONException ignored) {
        }
    }

    private static void triggerWhere(Context c, JSONObject cfg, JSONObject state, boolean timeout, long now) throws JSONException {
        JSONObject p = state.optJSONObject("pending");
        if (p == null || p.optBoolean("whereAsked", false)) return;
        cancelProvisional(c, p);
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", "unresolved");
            ev.put("reason", timeout ? "timeout" : "stopped");
            ev.put("pendingId", p.optString("pendingId", ""));
            ev.put("exitAt", p.optLong("exitAt", now));
            ev.put("at", now);
            ev.put("mode", p.optString("mode", ""));
            NativeStore.addEvent(c, ev);
        } catch (JSONException ignored) {
        }
        Notifier.cancel(c, Notifier.ID_ASK);
        Notifier.showWhere(c, cfg, timeout);
        savePending(c, cfg, state, null);
        state.remove("stationarySince");
        state.remove("stationaryLat");
        state.remove("stationaryLon");
        NativeStore.setState(c, state);
    }

    /** Vérifie le délai sans attendre un nouveau point GPS. */
    public static synchronized void tick(Context c) throws JSONException {
        JSONObject cfg = NativeStore.getConfig(c);
        JSONObject state = NativeStore.getState(c);
        JSONObject p = state.optJSONObject("pending");
        if (p == null || p.optBoolean("whereAsked", false)) return;
        long now = System.currentTimeMillis();
        ensureDay(state, now);
        if (now - p.optLong("exitAt", now) > timeoutMs(cfg)) {
            triggerWhere(c, cfg, state, true, now);
        } else {
            NativeStore.setState(c, state);
        }
    }

    /** Récap du soir : résumé des trajets du jour. */
    public static synchronized void eveningRecap(Context c) throws JSONException {
        JSONObject cfg = NativeStore.getConfig(c);
        long now = System.currentTimeMillis();
        JSONObject state = NativeStore.getState(c);
        ensureDay(state, now);
        int trips = state.optInt("dayTrips", 0);
        double km = state.optDouble("dayKm", 0.0);
        double co2 = state.optDouble("dayCo2", 0.0);
        if (trips > 0) {
            JSONObject ev = new JSONObject();
            ev.put("type", "recap");
            ev.put("day", NativeStore.todayKey(now));
            ev.put("trips", trips);
            ev.put("km", km);
            ev.put("co2", co2);
            ev.put("at", now);
            NativeStore.addEvent(c, ev);
            Notifier.showRecap(c, cfg, trips, km, co2);
        }
        NativeStore.setState(c, state);
        ZoneReceiver.scheduleRecap(c);
    }

}
