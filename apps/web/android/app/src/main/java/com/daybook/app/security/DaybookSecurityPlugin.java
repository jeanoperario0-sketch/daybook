package com.daybook.app.security;

import android.util.Base64;
import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Arrays;
import java.util.regex.Pattern;

import javax.crypto.AEADBadTagException;

/** Android Keystore sealing and screenshot blocking. Never returns or logs key material. */
@CapacitorPlugin(name = "DaybookSecurity")
public class DaybookSecurityPlugin extends Plugin {

    private static final Pattern SAFE_ALIAS = Pattern.compile("^[A-Za-z0-9_.-]{1,64}$");

    private static String alias(PluginCall call) {
        String alias = call.getString("alias");
        if (alias == null || !SAFE_ALIAS.matcher(alias).matches()) {
            throw new IllegalArgumentException("Invalid key alias.");
        }
        return alias;
    }

    @PluginMethod
    public void keystoreSeal(PluginCall call) {
        try {
            byte[] data = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
            byte[] sealed = KeystoreSealer.seal(alias(call), data);
            JSObject result = new JSObject();
            result.put("sealed", Base64.encodeToString(sealed, Base64.NO_WRAP));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("The device key could not seal data.", "SEAL_FAILED");
        }
    }

    @PluginMethod
    public void keystoreOpen(PluginCall call) {
        byte[] data = null;
        try {
            data = KeystoreSealer.open(alias(call), Base64.decode(call.getString("sealed", ""), Base64.NO_WRAP));
            JSObject result = new JSObject();
            result.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
            call.resolve(result);
        } catch (KeystoreSealer.KeyMissingException e) {
            call.reject(e.getMessage(), "KEY_MISSING");
        } catch (AEADBadTagException e) {
            call.reject("The sealed data was altered or belongs to another key.", "DECRYPT_FAILED");
        } catch (Exception e) {
            call.reject("The device key could not open data.", "OPEN_FAILED");
        } finally {
            if (data != null) {
                Arrays.fill(data, (byte) 0);
            }
        }
    }

    @PluginMethod
    public void keystoreDelete(PluginCall call) {
        try {
            KeystoreSealer.delete(alias(call));
            call.resolve();
        } catch (Exception e) {
            call.reject("The device key could not be deleted.", "DELETE_FAILED");
        }
    }

    @PluginMethod
    public void keystoreInfo(PluginCall call) {
        try {
            String alias = alias(call);
            JSObject result = new JSObject();
            result.put("exists", KeystoreSealer.exists(alias));
            result.put("securityLevel", KeystoreSealer.securityLevel(alias));
            call.resolve(result);
        } catch (Exception e) {
            call.reject("The device key could not be inspected.", "INFO_FAILED");
        }
    }

    /** Blocks screenshots, screen recording and the app-switcher preview while enabled. */
    @PluginMethod
    public void setSecureScreen(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        getActivity().runOnUiThread(() -> {
            if (enabled) {
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            } else {
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
            call.resolve();
        });
    }
}
