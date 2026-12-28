package org.ecopulse.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import org.json.JSONObject;

/** Notifications locales (canal, actions, textes FR/EN). */
public final class Notifier {
    public static final String CH_ALERTS = "ecopulse_alerts";
    public static final String CH_MONITOR = "ecopulse_monitor";
    public static final int ID_ASK = 1001;
    public static final int ID_CONFIRM = 1002;
    public static final int ID_WHERE = 1003;
    public static final int ID_ALERT = 1004;
    public static final int ID_RECAP = 1005;
    public static final int ID_FOREGROUND = 2000;

    private Notifier() {}

    public static void ensureChannels(Context c, JSONObject cfg) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        String lang = NativeStore.lang(cfg);
        NotificationChannel alerts = new NotificationChannel(
                CH_ALERTS,
                "en".equals(lang) ? "EcoPulse alerts" : "Alertes EcoPulse",
                NotificationManager.IMPORTANCE_HIGH);
        alerts.setDescription("en".equals(lang)
                ? "Departure questions, confirmed trips and threshold alerts"
                : "Questions de départ, trajets confirmés et alertes de seuil");
        nm.createNotificationChannel(alerts);
        NotificationChannel monitor = new NotificationChannel(
                CH_MONITOR,
                "en".equals(lang) ? "Trip monitoring" : "Suivi des trajets",
                NotificationManager.IMPORTANCE_LOW);
        monitor.setShowBadge(false);
        nm.createNotificationChannel(monitor);
    }

    private static String s(JSONObject cfg, String fr, String en) {
        return "en".equals(NativeStore.lang(cfg)) ? en : fr;
    }

    private static PendingIntent openApp(Context c) {
        Intent i = new Intent(c, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 1, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent actionBroadcast(Context c, String action, String extraKey, String extraValue, int req) {
        Intent i = new Intent(c, ZoneReceiver.class);
        i.setAction(action);
        if (extraKey != null) i.putExtra(extraKey, extraValue);
        return PendingIntent.getBroadcast(c, req, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    public static Notification foreground(Context c, JSONObject cfg) {
        String text = s(cfg,
                "Surveille tes zones pour détecter les départs",
                "Watching your zones for departures");
        return new NotificationCompat.Builder(c, CH_MONITOR)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle("EcoPulse")
                .setContentText(text)
                .setContentIntent(openApp(c))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    public static void showAsk(Context c, JSONObject cfg, boolean workday, JSONObject destsInfo) {
        ensureChannels(c, cfg);
        String title = workday
                ? s(cfg, "Tu vas au travail ?", "Are you going to work?")
                : s(cfg, "Tu vas où ?", "Where are you going?");
        String text = workday
                ? s(cfg, "Départ de chez toi détecté. Réponds pour compter ton trajet.",
                        "Leaving home detected. Answer so we can count your trip.")
                : s(cfg, "Départ détecté. Réponds pour compter ton trajet.",
                        "Departure detected. Answer so we can count your trip.");
        if (!workday) {
            String usual = destsInfo != null ? destsInfo.optString("usualText", "") : "";
            if (!usual.isEmpty()) {
                text = s(cfg, "Destination habituelle aujourd'hui : ", "Usual destination today: ") + usual
                        + s(cfg, ". Réponds pour compter ton trajet.", ". Answer so we can count your trip.");
            }
        }
        String car = workday
                ? s(cfg, "Oui, en voiture", "Yes, by car")
                : s(cfg, "En voiture", "By car");
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_ALERTS)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(openApp(c))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(false)
                .addAction(0, car, actionBroadcast(c, ZoneReceiver.ACTION_ANSWER, "answer", "car", 11))
                .addAction(0, s(cfg, "À pied", "Walk"), actionBroadcast(c, ZoneReceiver.ACTION_ANSWER, "answer", "walk", 12))
                .addAction(0, s(cfg, "Autre", "Other"), actionBroadcast(c, ZoneReceiver.ACTION_ANSWER, "answer", "other", 13));
        notify(c, ID_ASK, b.build());
    }


    public static void showProvisional(Context c, JSONObject cfg, String mode, double km, double co2) {
        ensureChannels(c, cfg);
        String title = s(cfg, "Trajet provisoire", "Provisional trip");
        String body;
        if ("car".equals(mode)) {
            body = s(cfg, "En voiture", "By car") + " · "
                    + ("fr".equals(NativeStore.lang(cfg))
                        ? NativeStore.fr(km, 1) + " km · " + NativeStore.fr(co2, 2) + " kg CO₂"
                        : NativeStore.en(km, 1) + " km · " + NativeStore.en(co2, 2) + " kg CO₂")
                    + s(cfg, ". En attente de l'arrivée pour confirmer.", ". Waiting for arrival to confirm.");
        } else if ("walk".equals(mode)) {
            body = s(cfg, "À pied · 0 kg CO₂. En attente de l'arrivée.", "Walk · 0 kg CO₂. Waiting for arrival.");
        } else {
            body = s(cfg, "Autre mode · non compté pour l'instant.", "Other mode · not counted for now.");
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_ALERTS)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(openApp(c))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true);
        notify(c, ID_ASK, b.build());
    }

    public static void showConfirm(Context c, JSONObject cfg, String destName, double km, double co2, String mode) {
        ensureChannels(c, cfg);
        String title = s(cfg, "Trajet confirmé", "Trip confirmed");
        String body;
        if ("walk".equals(mode)) {
            body = destName + " · " + s(cfg, "à pied", "walk") + " · 0 kg CO₂";
        } else if ("other".equals(mode)) {
            body = destName + " · " + s(cfg, "autre mode (non compté)", "other mode (not counted)");
        } else {
            String num = "fr".equals(NativeStore.lang(cfg))
                    ? NativeStore.fr(km, 1) + " km · " + NativeStore.fr(co2, 2) + " kg CO₂"
                    : NativeStore.en(km, 1) + " km · " + NativeStore.en(co2, 2) + " kg CO₂";
            body = destName + " · " + num;
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_ALERTS)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(openApp(c))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true);
        notify(c, ID_CONFIRM, b.build());
    }

    public static void showWhere(Context c, JSONObject cfg, boolean timeout) {
        ensureChannels(c, cfg);
        String title = timeout
                ? s(cfg, "Finalement, tu es allé où ?", "Where did you end up going?")
                : s(cfg, "Tu es allé où ?", "Where did you go?");
        String text = s(cfg,
                "Tu t'es arrêté hors de tes lieux enregistrés. Aucun trajet domicile–travail n'est compté.",
                "You stopped outside your saved places. No home–work trip was counted.");
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_ALERTS)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(openApp(c))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .addAction(0, s(cfg, "Ouvrir EcoPulse", "Open EcoPulse"), openApp(c));
        notify(c, ID_WHERE, b.build());
    }

    public static void showAlert(Context c, JSONObject cfg, double totalKg, double baseKg, boolean zeroBase) {
        ensureChannels(c, cfg);
        String title = s(cfg, "Au-dessus de ta base du jour", "Above today's baseline");
        String body;
        if (zeroBase) {
            body = s(cfg, "Alerte : ", "Alert: ")
                    + ("fr".equals(NativeStore.lang(cfg)) ? NativeStore.fr(totalKg, 2) : NativeStore.en(totalKg, 2))
                    + s(cfg, " kg aujourd'hui, alors que ta base est de 0 kg (dimanche, jour férié ou télétravail).",
                            " kg today, while your baseline is 0 kg (weekend, public holiday or remote day).");
        } else {
            body = s(cfg, "Aujourd'hui : ", "Today: ")
                    + ("fr".equals(NativeStore.lang(cfg)) ? NativeStore.fr(totalKg, 2) : NativeStore.en(totalKg, 2))
                    + " kg CO₂ "
                    + s(cfg, "pour une base de ", "against a baseline of ")
                    + ("fr".equals(NativeStore.lang(cfg)) ? NativeStore.fr(baseKg, 2) : NativeStore.en(baseKg, 2))
                    + " kg.";
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_ALERTS)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(openApp(c))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true);
        notify(c, ID_ALERT, b.build());
    }

    public static void showRecap(Context c, JSONObject cfg, int trips, double km, double co2) {
        ensureChannels(c, cfg);
        String title = s(cfg, "Voici ta journée, c'est juste ?", "Here is your day, is it right?");
        String body = "fr".equals(NativeStore.lang(cfg))
                ? trips + (trips > 1 ? " trajets" : " trajet") + " · " + NativeStore.fr(km, 1) + " km · " + NativeStore.fr(co2, 2) + " kg CO₂"
                : trips + (trips > 1 ? " trips" : " trip") + " · " + NativeStore.en(km, 1) + " km · " + NativeStore.en(co2, 2) + " kg CO₂";
        body += s(cfg, ". Ouvre EcoPulse pour corriger ou ajouter un trajet.", ". Open EcoPulse to fix or add a trip.");
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_ALERTS)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(openApp(c))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .addAction(0, s(cfg, "Ouvrir EcoPulse", "Open EcoPulse"), openApp(c));
        notify(c, ID_RECAP, b.build());
    }

    private static void notify(Context c, int id, Notification n) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(id, n);
    }

    public static void cancel(Context c, int id) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(id);
    }
}
