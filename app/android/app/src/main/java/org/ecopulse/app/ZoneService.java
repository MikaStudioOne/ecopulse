package org.ecopulse.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.annotation.Nullable;
import androidx.core.app.ServiceCompat;
import org.json.JSONObject;

/** Service de premier plan : surveille les zones toutes les 2 s, même app balayée. */
public class ZoneService extends Service implements LocationListener {
    public static final String ACTION_START = "org.ecopulse.app.action.START_ZONES";
    public static final String ACTION_STOP = "org.ecopulse.app.action.STOP_ZONES";
    private static final long PERIOD_MS = 2000L;
    private Location last;
    private boolean running = false;
    private Handler handler;
    private Runnable ticker;

    public static boolean isConfigured(Context c) {
        JSONObject cfg = NativeStore.getConfig(c);
        return cfg.optBoolean("enabled", false) && cfg.optJSONObject("home") != null;
    }

    public static void startIfConfigured(Context c) {
        if (!isConfigured(c)) return;
        if (!NativeStore.locationGranted(c)) return;
        try {
            Intent i = new Intent(c, ZoneService.class);
            i.setAction(ACTION_START);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Exception ignored) {
            // Android peut refuser un démarrage depuis l'arrière-plan ; le récap du soir reste programmé.
        }
    }

    public static void stop(Context c) {
        c.stopService(new Intent(c, ZoneService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        handler = new Handler(Looper.getMainLooper());
        ticker = new Runnable() {
            @Override
            public void run() {
                if (!running) return;
                try {
                    JSONObject cfg = NativeStore.getConfig(getApplicationContext());
                    if (last != null) {
                        ZoneEngine.processLocation(getApplicationContext(), last, cfg);
                    }
                    ZoneEngine.tick(getApplicationContext());
                } catch (Exception ignored) {
                }
                handler.postDelayed(this, PERIOD_MS);
            }
        };
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        JSONObject cfg = NativeStore.getConfig(this);
        Notifier.ensureChannels(this, cfg);
        try {
            ServiceCompat.startForeground(this, Notifier.ID_FOREGROUND, Notifier.foreground(this, cfg),
                    Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
        } catch (Exception e) {
            // Permission refusée ou restriction de démarrage : on s'arrête proprement.
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!running) {
            running = true;
            startLocationUpdates();
            handler.removeCallbacks(ticker);
            handler.postDelayed(ticker, PERIOD_MS);
        }
        return START_STICKY;
    }

    private void startLocationUpdates() {
        try {
            LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return;
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, PERIOD_MS, 0f, this, Looper.getMainLooper());
                Location l = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (l != null) last = l;
            }
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, PERIOD_MS, 0f, this, Looper.getMainLooper());
                if (last == null) {
                    Location l = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                    if (l != null) last = l;
                }
            }
        } catch (SecurityException ignored) {
        }
    }

    @Override
    public void onLocationChanged(Location location) {
        if (location == null) return;
        last = location;
        try {
            JSONObject cfg = NativeStore.getConfig(this);
            ZoneEngine.processLocation(getApplicationContext(), location, cfg);
            ZoneEngine.tick(getApplicationContext());
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {}

    @Override
    public void onProviderEnabled(String provider) {}

    @Override
    public void onProviderDisabled(String provider) {}

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacks(ticker);
        try {
            LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            if (lm != null) lm.removeUpdates(this);
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }
}
