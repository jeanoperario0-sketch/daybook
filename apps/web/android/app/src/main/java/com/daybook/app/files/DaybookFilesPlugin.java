package com.daybook.app.files;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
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
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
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

    // Automatic backups ---------------------------------------------------------------

    /*
     * The person chooses one folder in shared storage (for example Documents/Daybook)
     * through the system folder picker. Daybook keeps permission to that folder only,
     * remembers its address in this app's preferences, and writes its own encrypted
     * backup files there. Those files stay when Daybook is uninstalled. JavaScript can
     * write only file names of the automatic-backup form and can delete only older
     * files of that form: nothing else in the folder is read, changed or removed.
     */

    private static final String PREFERENCES = "daybook_files";
    private static final String BACKUP_TREE = "backup_tree";
    private static final Pattern AUTO_BACKUP =
            Pattern.compile("^daybook-auto-\\d{4}-\\d{2}-\\d{2}-\\d{6}\\.daybook$");
    private static final String AUTO_PREFIX = "daybook-auto-";
    private static final int ACCESS =
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFERENCES, android.content.Context.MODE_PRIVATE);
    }

    /** The chosen folder, or null if none was chosen. */
    private Uri storedTree() {
        String value = preferences().getString(BACKUP_TREE, null);
        return value == null ? null : Uri.parse(value);
    }

    /** True while Daybook still has permission to read and write the folder. */
    private boolean hasAccess(Uri tree) {
        for (UriPermission permission : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (permission.getUri().equals(tree) && permission.isReadPermission()
                    && permission.isWritePermission()) {
                return true;
            }
        }
        return false;
    }

    private static Uri folderDocument(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    private static final class Child {
        final String documentId;
        final String name;

        Child(String documentId, String name) {
            this.documentId = documentId;
            this.name = name;
        }
    }

    private List<Child> children(Uri tree) {
        List<Child> result = new ArrayList<>();
        Uri uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] columns = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME
        };
        try (Cursor cursor = getContext().getContentResolver().query(uri, columns, null, null, null)) {
            while (cursor != null && cursor.moveToNext()) {
                result.add(new Child(cursor.getString(0), cursor.getString(1)));
            }
        }
        return result;
    }

    private String displayName(Uri tree) {
        String[] columns = {DocumentsContract.Document.COLUMN_DISPLAY_NAME};
        try (Cursor cursor = getContext().getContentResolver().query(folderDocument(tree), columns, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                return cursor.getString(0);
            }
        } catch (Exception ignored) {
            // Fall through to a generic name.
        }
        return "Backup folder";
    }

    /** The folder's name and the newest automatic backup in it. */
    private JSObject describeFolder(Uri tree) {
        JSObject folder = new JSObject();
        folder.put("name", displayName(tree));
        String latest = null;
        for (Child child : children(tree)) {
            if (child.name != null && AUTO_BACKUP.matcher(child.name).matches()
                    && (latest == null || child.name.compareTo(latest) > 0)) {
                latest = child.name;
            }
        }
        folder.put("latest", latest);
        return folder;
    }

    @PluginMethod
    public void backupFolder(PluginCall call) {
        JSObject outcome = new JSObject();
        Uri tree = storedTree();
        if (tree == null) {
            outcome.put("state", "none");
        } else if (!hasAccess(tree)) {
            outcome.put("state", "lost");
        } else {
            try {
                outcome.put("state", "ready");
                outcome.put("folder", describeFolder(tree));
            } catch (Exception e) {
                outcome.put("state", "lost");
            }
        }
        call.resolve(outcome);
    }

    @PluginMethod
    public void chooseBackupFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(ACCESS | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "onBackupFolderChosen");
    }

    @ActivityCallback
    private void onBackupFolderChosen(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject outcome = new JSObject();
        Uri tree = result.getData() != null ? result.getData().getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || tree == null) {
            outcome.put("chosen", false);
            call.resolve(outcome);
            return;
        }
        try {
            ContentResolver resolver = getContext().getContentResolver();
            resolver.takePersistableUriPermission(tree, ACCESS);
            Uri previous = storedTree();
            if (previous != null && !previous.equals(tree)) {
                releaseQuietly(previous);
            }
            preferences().edit().putString(BACKUP_TREE, tree.toString()).apply();
            outcome.put("chosen", true);
            outcome.put("folder", describeFolder(tree));
            call.resolve(outcome);
        } catch (Exception e) {
            call.reject("Daybook cannot save files in that folder. Choose another one.", "FOLDER_REFUSED");
        }
    }

    private void releaseQuietly(Uri tree) {
        try {
            getContext().getContentResolver().releasePersistableUriPermission(tree, ACCESS);
        } catch (Exception ignored) {
            // Already released.
        }
    }

    /** Stops automatic backups. Files already in the folder stay. */
    @PluginMethod
    public void forgetBackupFolder(PluginCall call) {
        Uri tree = storedTree();
        if (tree != null) {
            releaseQuietly(tree);
        }
        preferences().edit().remove(BACKUP_TREE).apply();
        call.resolve();
    }

    /**
     * Writes one automatic backup, then removes the oldest automatic backups so
     * that {@code keep} remain. The file is written under a temporary name and
     * renamed when complete, so an interrupted write never looks like a backup.
     */
    @PluginMethod
    public void writeAutoBackup(PluginCall call) {
        String name = call.getString("name");
        int keep = call.getInt("keep", 3);
        if (name == null || !AUTO_BACKUP.matcher(name).matches() || keep < 1 || keep > 20) {
            call.reject("Invalid backup name.", "INVALID");
            return;
        }
        Uri tree = storedTree();
        if (tree == null || !hasAccess(tree)) {
            call.reject("The backup folder is no longer available.", "NO_FOLDER");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        Uri written = null;
        try {
            byte[] data = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
            Uri parent = folderDocument(tree);
            written = DocumentsContract.createDocument(resolver, parent, "application/octet-stream", name + PARTIAL);
            if (written == null) {
                throw new IOException("Could not create the file.");
            }
            try (OutputStream out = resolver.openOutputStream(written, "wt")) {
                if (out == null) {
                    throw new IOException("No output stream.");
                }
                out.write(data);
            }
            // A backup made earlier in the same second is replaced by this newer one.
            for (Child child : children(tree)) {
                if (name.equals(child.name)) {
                    deleteQuietly(DocumentsContract.buildDocumentUriUsingTree(tree, child.documentId));
                }
            }
            Uri renamed = DocumentsContract.renameDocument(resolver, written, name);
            written = null;
            if (renamed == null) {
                throw new IOException("Could not name the file.");
            }
            prune(tree, keep);
            JSObject outcome = new JSObject();
            outcome.put("folder", describeFolder(tree));
            call.resolve(outcome);
        } catch (Exception e) {
            if (written != null) {
                deleteQuietly(written);
            }
            call.reject("The backup could not be saved in the folder.", "SAVE_FAILED");
        }
    }

    /** Removes automatic backups beyond the newest {@code keep}, and leftovers of interrupted writes. */
    private void prune(Uri tree, int keep) {
        List<String> backups = new ArrayList<>();
        List<Child> all = children(tree);
        for (Child child : all) {
            if (child.name == null || !child.name.startsWith(AUTO_PREFIX)) {
                continue;
            }
            if (AUTO_BACKUP.matcher(child.name).matches()) {
                backups.add(child.name);
            } else if (child.name.endsWith(PARTIAL)
                    && AUTO_BACKUP.matcher(child.name.substring(0, child.name.length() - PARTIAL.length())).matches()) {
                deleteQuietly(DocumentsContract.buildDocumentUriUsingTree(tree, child.documentId));
            }
        }
        Collections.sort(backups, Collections.reverseOrder());
        List<String> extra = backups.size() > keep ? backups.subList(keep, backups.size()) : new ArrayList<>();
        for (Child child : all) {
            if (child.name != null && extra.contains(child.name)) {
                deleteQuietly(DocumentsContract.buildDocumentUriUsingTree(tree, child.documentId));
            }
        }
    }

    private void deleteQuietly(Uri document) {
        try {
            DocumentsContract.deleteDocument(getContext().getContentResolver(), document);
        } catch (Exception ignored) {
            // Removed at the next backup.
        }
    }
}
