package com.daybook.app.database;

import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Capacitor bridge to {@link EncryptedDatabase}. Every call runs on one
 * dedicated thread, because SQLite transactions on Android are bound to the
 * thread that began them. Error messages never include keys or bound values.
 */
@CapacitorPlugin(name = "DaybookDatabase")
public class DaybookDatabasePlugin extends Plugin {

    private static final Pattern SAFE_NAME = Pattern.compile("^[A-Za-z0-9_.-]{1,64}$");
    private static final Pattern RAW_KEY = Pattern.compile("^x'[0-9a-f]{64}'$");

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private EncryptedDatabase database;

    private interface Task {
        void run() throws Exception;
    }

    private void onWorker(PluginCall call, Task task) {
        worker.execute(() -> {
            try {
                task.run();
            } catch (EncryptedDatabase.WrongKeyException e) {
                call.reject(e.getMessage(), "WRONG_KEY");
            } catch (Exception e) {
                call.reject("Database operation failed: " + e.getClass().getSimpleName()
                    + (e.getMessage() != null ? ": " + e.getMessage() : ""), "DATABASE_ERROR");
            }
        });
    }

    private File file(PluginCall call) {
        String name = call.getString("name");
        if (name == null || !SAFE_NAME.matcher(name).matches()) {
            throw new IllegalArgumentException("Invalid database name.");
        }
        return getContext().getDatabasePath(name);
    }

    private EncryptedDatabase requireOpen() {
        if (database == null || !database.isOpen()) {
            throw new IllegalStateException("The database is not open.");
        }
        return database;
    }

    @PluginMethod
    public void open(PluginCall call) {
        onWorker(call, () -> {
            File file = file(call);
            String key = call.getString("key");
            if (key == null || !RAW_KEY.matcher(key).matches()) {
                throw new IllegalArgumentException("A 256-bit raw key is required.");
            }
            if (database != null) {
                database.close();
                database = null;
            }
            database = EncryptedDatabase.open(file, key.getBytes(StandardCharsets.US_ASCII));
            call.resolve();
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        onWorker(call, () -> {
            if (database != null) {
                database.close();
                database = null;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void execute(PluginCall call) {
        onWorker(call, () -> {
            int changes = requireOpen().execute(sql(call), args(call));
            JSObject result = new JSObject();
            result.put("changes", changes);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void executeBatch(PluginCall call) {
        onWorker(call, () -> {
            JSArray statements = call.getArray("statements", new JSArray());
            requireOpen().executeBatch(statements.<String>toList());
            call.resolve();
        });
    }

    @PluginMethod
    public void query(PluginCall call) {
        onWorker(call, () -> {
            JSArray rows = new JSArray();
            for (Map<String, Object> row : requireOpen().query(sql(call), args(call))) {
                JSObject json = new JSObject();
                for (Map.Entry<String, Object> column : row.entrySet()) {
                    Object value = column.getValue();
                    if (value instanceof byte[]) {
                        JSObject blob = new JSObject();
                        blob.put("$base64", Base64.encodeToString((byte[]) value, Base64.NO_WRAP));
                        json.put(column.getKey(), blob);
                    } else {
                        json.put(column.getKey(), value == null ? JSONObject.NULL : value);
                    }
                }
                rows.put(json);
            }
            JSObject result = new JSObject();
            result.put("rows", rows);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void beginTransaction(PluginCall call) {
        onWorker(call, () -> {
            requireOpen().beginTransaction();
            call.resolve();
        });
    }

    @PluginMethod
    public void commitTransaction(PluginCall call) {
        onWorker(call, () -> {
            requireOpen().commitTransaction();
            call.resolve();
        });
    }

    @PluginMethod
    public void rollbackTransaction(PluginCall call) {
        onWorker(call, () -> {
            requireOpen().rollbackTransaction();
            call.resolve();
        });
    }

    @PluginMethod
    public void exists(PluginCall call) {
        onWorker(call, () -> {
            JSObject result = new JSObject();
            result.put("exists", file(call).exists());
            call.resolve(result);
        });
    }

    @PluginMethod
    public void deleteDatabase(PluginCall call) {
        onWorker(call, () -> {
            if (database != null) {
                database.close();
                database = null;
            }
            EncryptedDatabase.delete(file(call));
            call.resolve();
        });
    }

    @PluginMethod
    public void inspect(PluginCall call) {
        onWorker(call, () -> {
            File file = file(call);
            JSObject result = new JSObject();
            result.put("exists", file.exists());
            result.put("plaintextHeader", EncryptedDatabase.hasPlaintextHeader(file));
            result.put("cipherVersion", database != null && database.isOpen() ? database.cipherVersion() : JSONObject.NULL);
            call.resolve(result);
        });
    }

    private static String sql(PluginCall call) {
        String sql = call.getString("sql");
        if (sql == null || sql.trim().isEmpty()) {
            throw new IllegalArgumentException("SQL is required.");
        }
        return sql;
    }

    private static Object[] args(PluginCall call) throws JSONException {
        JSONArray params = call.getArray("params", new JSArray());
        List<Object> values = new ArrayList<>();
        for (int i = 0; i < params.length(); i++) {
            Object value = params.get(i);
            if (value == JSONObject.NULL) {
                values.add(null);
            } else if (value instanceof JSONObject && ((JSONObject) value).has("$base64")) {
                values.add(Base64.decode(((JSONObject) value).getString("$base64"), Base64.NO_WRAP));
            } else {
                values.add(value);
            }
        }
        return values.toArray();
    }

    @Override
    protected void handleOnDestroy() {
        worker.execute(() -> {
            if (database != null) {
                database.close();
                database = null;
            }
        });
        worker.shutdown();
    }
}
