package org.ecopulse.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "EcoPulseNative")
public class EcoPulsePlugin extends Plugin {

    private final Map<String, Translator> translators = new HashMap<>();

    @PluginMethod
    public void configure(PluginCall call) {
        try {
            JSONObject cfg = new JSONObject(call.getData().toString());
            NativeStore.setConfig(getContext(), cfg);
            Notifier.ensureChannels(getContext(), cfg);
            if (cfg.optBoolean("enabled", false)) {
                ZoneReceiver.scheduleRecap(getContext());
                ZoneService.startIfConfigured(getContext());
                if (!ZoneService.isConfigured(getContext()) || !NativeStore.locationGranted(getContext())) {
                    ZoneService.stop(getContext());
                }
            } else {
                ZoneService.stop(getContext());
            }
            call.resolve(statusObject());
        } catch (Exception e) {
            call.reject("configure failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        String[] perms;
        if (Build.VERSION.SDK_INT >= 33) {
            perms = new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                    Manifest.permission.POST_NOTIFICATIONS
            };
        } else {
            perms = new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
            };
        }
        ActivityCompat.requestPermissions(getActivity(), perms, 9901);
        call.resolve(statusObject());
    }

    @PluginMethod
    public void requestBackgroundLocation(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 29) {
            boolean fine = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean bg = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (fine && !bg) {
                ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, 9902);
            }
        }
        call.resolve(statusObject());
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(statusObject());
    }

    private JSObject statusObject() {
        JSObject o = new JSObject();
        boolean fine = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        String loc = fine ? "granted" : (coarse ? "coarse" : "denied");
        o.put("location", loc);
        boolean bg = Build.VERSION.SDK_INT < 29
                || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
        o.put("backgroundLocation", bg);
        o.put("notifications", NativeStore.notificationsGranted(getContext()));
        o.put("service", ZoneService.isConfigured(getContext()) && (fine || coarse));
        o.put("platform", "android");
        return o;
    }

    @PluginMethod
    public void getEvents(PluginCall call) {
        boolean clear = Boolean.TRUE.equals(call.getBoolean("clear", false));
        JSONArray arr = NativeStore.getEvents(getContext());
        JSObject o = new JSObject();
        o.put("json", arr.toString());
        if (clear) NativeStore.clearEvents(getContext());
        call.resolve(o);
    }

    /** Données effacées ou démo : plus de suivi de position, plus de lieux gardés. */
    @PluginMethod
    public void reset(PluginCall call) {
        ZoneService.stop(getContext());
        synchronized (ZoneEngine.class) { NativeStore.forget(getContext()); }
        NotificationManagerCompat.from(getContext()).cancelAll();
        call.resolve();
    }

    @PluginMethod
    public void clearEvents(PluginCall call) {
        NativeStore.clearEvents(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        i.setData(Uri.fromParts("package", getContext().getPackageName(), null));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void syncConfig(PluginCall call) {
        configure(call);
    }

    @PluginMethod
    public void translateTexts(PluginCall call) {
        String sourceTag = call.getString("source", "en");
        String targetTag = call.getString("target", "es");
        org.json.JSONArray texts = call.getArray("texts");
        if (texts == null) {
            call.resolve(new JSObject());
            return;
        }
        final String src = TranslateLanguage.fromLanguageTag(sourceTag);
        final String tgt = TranslateLanguage.fromLanguageTag(targetTag);
        if (src == null || tgt == null || src.equals(tgt)) {
            JSObject res = new JSObject();
            res.put("json", texts.toString());
            call.resolve(res);
            return;
        }
        call.setKeepAlive(true);
        final String[] inputs = new String[texts.length()];
        for (int i = 0; i < texts.length(); i++) inputs[i] = texts.optString(i, "");
        getBridge().execute(() -> {
            try {
                String key = src + ">" + tgt;
                Translator translator = translators.get(key);
                if (translator == null) {
                    TranslatorOptions opts = new TranslatorOptions.Builder()
                            .setSourceLanguage(src)
                            .setTargetLanguage(tgt)
                            .build();
                    translator = Translation.getClient(opts);
                    translators.put(key, translator);
                }
                Tasks.await(translator.downloadModelIfNeeded(), 40, TimeUnit.SECONDS);
                org.json.JSONArray out = new org.json.JSONArray();
                for (String text : inputs) {
                    if (text == null || text.trim().isEmpty()) {
                        out.put(text == null ? "" : text);
                        continue;
                    }
                    try {
                        String tr = Tasks.await(translator.translate(text), 10, TimeUnit.SECONDS);
                        out.put(tr == null ? text : tr);
                    } catch (Exception e) {
                        out.put(text);
                    }
                }
                JSObject res = new JSObject();
                res.put("json", out.toString());
                call.setKeepAlive(false);
                call.resolve(res);
            } catch (Exception e) {
                call.setKeepAlive(false);
                call.reject("translate failed: " + e.getMessage());
            }
        });
    }
}
