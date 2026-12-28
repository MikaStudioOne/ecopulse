package org.ecopulse.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import java.util.Calendar;

/** Reçoit les réponses aux notifications, les alarmes de délai et le récap du soir. */
public class ZoneReceiver extends BroadcastReceiver {
    public static final String ACTION_ANSWER = "org.ecopulse.app.action.ANSWER";
    public static final String ACTION_TIMEOUT = "org.ecopulse.app.action.TIMEOUT_CHECK";
    public static final String ACTION_RECAP = "org.ecopulse.app.action.EVENING_RECAP";
    public static final String ACTION_RESCHEDULE = "org.ecopulse.app.action.RESCHEDULE";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (action == null) return;
        Context app = context.getApplicationContext();
        switch (action) {
            case ACTION_ANSWER:
                try { ZoneEngine.answer(app, intent.getStringExtra("answer")); } catch (Exception ignored) {}
                break;
            case ACTION_TIMEOUT:
                try { ZoneEngine.tick(app); } catch (Exception ignored) {}
                break;
            case ACTION_RECAP:
                try { ZoneEngine.eveningRecap(app); } catch (Exception ignored) {}
                break;
            case ACTION_RESCHEDULE:
                scheduleRecap(app);
                ZoneService.startIfConfigured(app);
                break;
            default:
                break;
        }
    }

    private static PendingIntent alarmIntent(Context c, String action, int req) {
        Intent i = new Intent(c, ZoneReceiver.class);
        i.setAction(action);
        return PendingIntent.getBroadcast(c, req, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Relance le service quelques secondes après le boot (via alarme). */
    public static void scheduleBootRetry(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = alarmIntent(c, ACTION_RESCHEDULE, 7103);
        long at = System.currentTimeMillis() + 45000;
        try {
            if (Build.VERSION.SDK_INT >= 23) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            else am.set(AlarmManager.RTC_WAKEUP, at, pi);
        } catch (Exception e) {
            try {
                if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                else am.set(AlarmManager.RTC_WAKEUP, at, pi);
            } catch (Exception ignored) {
            }
        }
    }

    public static void scheduleTimeout(Context c, long triggerAt) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = alarmIntent(c, ACTION_TIMEOUT, 7101);
        try {
            if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            else am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
        } catch (Exception ignored) {
        }
    }

    /** Programme le récap du soir à 20:30, tous les jours. */
    public static void scheduleRecap(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, 20);
        cal.set(Calendar.MINUTE, 30);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= System.currentTimeMillis()) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
        }
        PendingIntent pi = alarmIntent(c, ACTION_RECAP, 7102);
        try {
            if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
            else am.set(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
        } catch (Exception ignored) {
        }
    }
}
