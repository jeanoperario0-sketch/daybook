package com.daybook.app.files;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Attachment files in the app's private storage ({@code files/attachments}).
 *
 * <p>Files are named by UUID only and the bytes arrive already encrypted. No
 * method accepts or returns a path, so JavaScript cannot reach any other file.
 * Writes go to a temporary file first and are renamed into place, so a file
 * is either complete or absent. App storage is excluded from Android backups
 * ({@code allowBackup="false"}) and removed with the app.
 */
@CapacitorPlugin(name = "DaybookFiles")
public class DaybookFilesPlugin extends Plugin {

    private static final Pattern FILE_ID =
            Pattern.compile("^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$");
    private static final String DIRECTORY = "attachments";
    private static final String PARTIAL = ".partial";

    private File directory() throws IOException {
        File dir = new File(getContext().getFilesDir(), DIRECTORY);
        if (!dir.isDirectory() && !dir.mkdirs()) {
            throw new IOException("Cannot create the attachments folder.");
        }
        return dir;
    }

    private File fileFor(PluginCall call) throws IOException {
        String id = call.getString("id");
        if (id == null) {
            throw new IllegalArgumentException("Invalid file id.");
        }
        id = id.toLowerCase(Locale.ROOT);
        if (!FILE_ID.matcher(id).matches()) {
            throw new IllegalArgumentException("Invalid file id.");
        }
        return new File(directory(), id);
    }

    private static byte[] readAll(File file) throws IOException {
        long length = file.length();
        if (length > Integer.MAX_VALUE) {
            throw new IOException("File too large.");
        }
        byte[] data = new byte[(int) length];
        try (FileInputStream in = new FileInputStream(file)) {
            int offset = 0;
            while (offset < data.length) {
                int read = in.read(data, offset, data.length - offset);
                if (read < 0) {
                    throw new IOException("Unexpected end of file.");
                }
                offset += read;
            }
        }
        return data;
    }

    /** Bytes kept free so a full write never leaves the device with no room at all. */
    private static final long SPACE_MARGIN = 1024L * 1024L;

    /** Thrown when the device has no room for a file; reported to JavaScript as {@code NO_SPACE}. */
    static final class NoSpaceException extends IOException {
        NoSpaceException() {
            super("Not enough free space.");
        }
    }

    private static boolean isNoSpace(Exception e) {
        if (e instanceof NoSpaceException) return true;
        String message = e.getMessage();
        return message != null && (message.contains("ENOSPC") || message.contains("No space left"));
    }

    @PluginMethod
    public void write(PluginCall call) {
        File partial = null;
        try {
            File target = fileFor(call);
            byte[] data = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
            if (target.getParentFile().getUsableSpace() < data.length + SPACE_MARGIN) {
                throw new NoSpaceException();
            }
            partial = new File(target.getParentFile(), target.getName() + PARTIAL);
            try (FileOutputStream out = new FileOutputStream(partial)) {
                out.write(data);
                out.getFD().sync();
            }
            if (!partial.renameTo(target)) {
                //noinspection ResultOfMethodCallIgnored
                partial.delete();
                throw new IOException("Cannot move the file into place.");
            }
            call.resolve();
        } catch (IllegalArgumentException e) {
            call.reject("Invalid file id.", "INVALID_ID");
        } catch (Exception e) {
            if (partial != null) {
                //noinspection ResultOfMethodCallIgnored
                partial.delete();
            }
            if (isNoSpace(e)) {
                call.reject("There is not enough free space on this device.", "NO_SPACE");
            } else {
                call.reject("The file could not be written.", "WRITE_FAILED");
            }
        }
    }

    /** Bytes free for attachment files, so a restore can stop before it starts writing. */
    @PluginMethod
    public void freeSpace(PluginCall call) {
        try {
            long usable = Math.max(0L, directory().getUsableSpace() - SPACE_MARGIN);
            JSObject result = new JSObject();
            result.put("bytes", usable);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Free space could not be measured.", "SPACE_FAILED");
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        try {
            File file = fileFor(call);
            JSObject result = new JSObject();
            if (file.isFile()) {
                result.put("data", Base64.encodeToString(readAll(file), Base64.NO_WRAP));
            } else {
                result.put("data", JSObject.NULL);
            }
            call.resolve(result);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid file id.", "INVALID_ID");
        } catch (Exception e) {
            call.reject("The file could not be read.", "READ_FAILED");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        try {
            File file = fileFor(call);
            if (file.exists() && !file.delete()) {
                throw new IOException("Cannot delete.");
            }
            call.resolve();
        } catch (IllegalArgumentException e) {
            call.reject("Invalid file id.", "INVALID_ID");
        } catch (Exception e) {
            call.reject("The file could not be deleted.", "DELETE_FAILED");
        }
    }

    @PluginMethod
    public void list(PluginCall call) {
        try {
            JSArray ids = new JSArray();
            File[] files = directory().listFiles();
            if (files != null) {
                for (File file : files) {
                    String name = file.getName();
                    if (name.endsWith(PARTIAL)) {
                        // Left by a write that never finished: never referenced, so remove it.
                        //noinspection ResultOfMethodCallIgnored
                        file.delete();
                    } else if (file.isFile() && FILE_ID.matcher(name).matches()) {
                        ids.put(name);
                    }
                }
            }
            JSObject result = new JSObject();
            result.put("ids", ids);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("The files could not be listed.", "LIST_FAILED");
        }
    }

    private static final Pattern MEDIA_FILE =
            Pattern.compile("(?i).+\\.(jpe?g|png|webp|gif|heic|heif|avif)$");

    private static void deleteMedia(File dir, boolean recurse) {
        if (dir == null) {
            return;
        }
        File[] files = dir.listFiles();
        if (files == null) {
            return;
        }
        for (File file : files) {
            if (file.isDirectory()) {
                if (recurse) {
                    deleteMedia(file, true);
                }
            } else if (MEDIA_FILE.matcher(file.getName()).matches()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }

    /**
     * The camera and the photo picker hand photos over as plain files in app
     * storage. Once Daybook has read and encrypted them, those copies go.
     */
    @PluginMethod
    public void discardCaptures(PluginCall call) {
        deleteMedia(getContext().getExternalFilesDir(Environment.DIRECTORY_PICTURES), true);
        deleteMedia(getContext().getExternalCacheDir(), false);
        deleteMedia(getContext().getCacheDir(), false);
        call.resolve();
    }

    @PluginMethod
    public void saveDocument(PluginCall call) {
        String name = call.getString("name", "daybook-backup.daybook");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mimeType", "application/octet-stream"));
        intent.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "onDocumentChosen");
    }

    @ActivityCallback
    private void onDocumentChosen(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject outcome = new JSObject();
        Uri uri = result.getData() != null ? result.getData().getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            outcome.put("saved", false);
            call.resolve(outcome);
            return;
        }
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) {
                throw new IOException("No output stream.");
            }
            out.write(Base64.decode(call.getString("data", ""), Base64.NO_WRAP));
            outcome.put("saved", true);
            call.resolve(outcome);
        } catch (Exception e) {
            call.reject("The file could not be saved there.", "SAVE_FAILED");
        }
    }
}
