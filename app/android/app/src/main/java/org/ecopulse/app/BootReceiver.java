package org.ecopulse.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Redémarre le service et reprogramme le récap après un redémarrage du téléphone. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                && !Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(action)) return;
        Context app = context.getApplicationContext();
        ZoneReceiver.scheduleRecap(app);
        // Android 15+ refuse un service de localisation lancé directement depuis BOOT_COMPLETED.
        // On tente via une alarme (exemption possible), sinon le service sera relancé à l'ouverture de l'app.
        ZoneReceiver.scheduleBootRetry(app);
    }
}
