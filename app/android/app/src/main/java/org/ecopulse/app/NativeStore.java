package org.ecopulse.app;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Persistance locale du service natif : config, état, événements. */
public final class NativeStore {
    private static final String PREFS = "ecopulse_native";
    private static final int MAX_EVENTS = 400;

    private NativeStore() {}

    public static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static synchronized JSONObject getConfig(Context c) {
        String raw = prefs(c).getString("config", "");
        if (raw == null || raw.isEmpty()) return new JSONObject();
        try {
            return new JSONObject(raw);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    public static synchronized void setConfig(Context c, JSONObject cfg) {
        prefs(c).edit().putString("config", cfg.toString()).apply();
    }

    public static synchronized JSONObject getState(Context c) {
        String raw = prefs(c).getString("state", "");
        if (raw == null || raw.isEmpty()) return new JSONObject();
        try {
            return new JSONObject(raw);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    public static synchronized void setState(Context c, JSONObject state) {
        prefs(c).edit().putString("state", state.toString()).apply();
    }

    public static synchronized JSONArray getEvents(Context c) {
        String raw = prefs(c).getString("events", "[]");
        try {
            return new JSONArray(raw == null ? "[]" : raw);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    public static synchronized JSONObject addEvent(Context c, JSONObject event) {
        try {
            long seq = prefs(c).getLong("event_seq", 0) + 1;
            prefs(c).edit().putLong("event_seq", seq).apply();
            event.put("id", "native-" + seq);
            if (!event.has("at")) event.put("at", System.currentTimeMillis());
            JSONArray arr = getEvents(c);
            arr.put(event);
            while (arr.length() > MAX_EVENTS) arr.remove(0);
            prefs(c).edit().putString("events", arr.toString()).apply();
        } catch (JSONException ignored) {
        }
        return event;
    }

    public static synchronized void clearEvents(Context c) {
        prefs(c).edit().putString("events", "[]").apply();
    }

    /** Oublie lieux, état et événements. Le compteur reste : un numéro d'événement ne sert jamais deux fois. */
    public static synchronized void forget(Context c) {
        prefs(c).edit().remove("config").remove("state").remove("events").commit();
    }

    public static synchronized void updateEvent(Context c, String id, JSONObject patch) {
        JSONArray arr = getEvents(c);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject ev = arr.optJSONObject(i);
            if (ev != null && id.equals(ev.optString("id"))) {
                java.util.Iterator<String> it = patch.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    try {
                        ev.put(k, patch.get(k));
                    } catch (JSONException ignored) {
                    }
                }
            }
        }
        prefs(c).edit().putString("events", arr.toString()).apply();
    }

    public static boolean locationGranted(Context c) {
        return c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
                || c.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    public static boolean fineLocationGranted(Context c) {
        return c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    public static boolean notificationsGranted(Context c) {
        if (android.os.Build.VERSION.SDK_INT < 33) return true;
        return c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    public static String lang(JSONObject cfg) {
        String l = cfg.optString("language", "fr");
        return "en".equals(l) ? "en" : "fr";
    }

    public static String todayKey(long ms) {
        java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT);
        return f.format(new java.util.Date(ms));
    }

    public static String hhmm(long ms) {
        java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT);
        return f.format(new java.util.Date(ms));
    }

    /** Distance en mètres (Haversine). */
    public static double haversine(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371000.0;
        double p1 = Math.toRadians(lat1), p2 = Math.toRadians(lat2);
        double dp = Math.toRadians(lat2 - lat1), dl = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dp / 2) * Math.sin(dp / 2)
                + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
        return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    public static String fr(double v, int decimals) {
        return String.format(java.util.Locale.ROOT, "%." + decimals + "f", v).replace('.', ',');
    }

    public static String en(double v, int decimals) {
        return String.format(java.util.Locale.ROOT, "%." + decimals + "f", v);
    }
}
