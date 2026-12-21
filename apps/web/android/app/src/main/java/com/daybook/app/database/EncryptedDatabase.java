package com.daybook.app.database;

import android.database.Cursor;

import net.zetetic.database.sqlcipher.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import net.zetetic.database.sqlcipher.SQLiteNotADatabaseException;
import net.zetetic.database.sqlcipher.SQLiteStatement;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * One SQLCipher 4 database (AES-256 pages, HMAC-SHA512 page authentication).
 *
 * The key is supplied on every open as a raw-key literal (x'64 hex digits').
 * It is never written to disk or logged; SQLCipher keeps it only in the open
 * connection. Not thread-safe: callers use one thread (see DaybookDatabasePlugin).
 */
public final class EncryptedDatabase {

    /** Thrown when the key does not decrypt the existing file. */
    public static final class WrongKeyException extends Exception {
        public WrongKeyException() {
            super("The database cannot be decrypted with this key.");
        }
    }

    private static final byte[] PLAINTEXT_HEADER = "SQLite format 3\u0000".getBytes(StandardCharsets.US_ASCII);
    private static volatile boolean libraryLoaded = false;

    private final SQLiteDatabase db;

    private EncryptedDatabase(SQLiteDatabase db) {
        this.db = db;
    }

    public static void loadLibrary() {
        if (!libraryLoaded) {
            synchronized (EncryptedDatabase.class) {
                if (!libraryLoaded) {
                    System.loadLibrary("sqlcipher");
                    libraryLoaded = true;
                }
            }
        }
    }

    /**
     * Opens or creates the database. {@code rawKey} is zero-filled before returning.
     */
    public static EncryptedDatabase open(File file, byte[] rawKey) throws WrongKeyException {
        loadLibrary();
        File parent = file.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IllegalStateException("Cannot create the database directory.");
        }
        SQLiteDatabase opened = null;
        try {
            opened = SQLiteDatabase.openDatabase(
                file.getAbsolutePath(), rawKey, null, SQLiteDatabase.CREATE_IF_NECESSARY, null, null);
            // Reading the schema forces SQLCipher to decrypt page 1: a wrong key fails here.
            try (Cursor cursor = opened.rawQuery("SELECT count(*) FROM sqlite_master", new Object[0])) {
                cursor.moveToFirst();
            }
            opened.setForeignKeyConstraintsEnabled(true);
            return new EncryptedDatabase(opened);
        } catch (SQLiteNotADatabaseException e) {
            closeQuietly(opened);
            throw new WrongKeyException();
        } catch (SQLiteException e) {
            closeQuietly(opened);
            String message = e.getMessage();
            if (message != null && message.contains("file is not a database")) {
                throw new WrongKeyException();
            }
            throw e;
        } finally {
            Arrays.fill(rawKey, (byte) 0);
        }
    }

    public int execute(String sql, Object[] args) {
        try (SQLiteStatement statement = db.compileStatement(sql)) {
            bind(statement, args);
            return statement.executeUpdateDelete();
        }
    }

    /** Runs each statement in order (Android runs one statement per call). */
    public void executeBatch(List<String> statements) {
        for (String statement : statements) {
            db.execSQL(statement);
        }
    }

    public List<Map<String, Object>> query(String sql, Object[] args) {
        List<Map<String, Object>> rows = new ArrayList<>();
        try (Cursor cursor = db.rawQuery(sql, args)) {
            String[] columns = cursor.getColumnNames();
            while (cursor.moveToNext()) {
                Map<String, Object> row = new LinkedHashMap<>();
                for (int i = 0; i < columns.length; i++) {
                    switch (cursor.getType(i)) {
                        case Cursor.FIELD_TYPE_INTEGER:
                            row.put(columns[i], cursor.getLong(i));
                            break;
                        case Cursor.FIELD_TYPE_FLOAT:
                            row.put(columns[i], cursor.getDouble(i));
                            break;
                        case Cursor.FIELD_TYPE_BLOB:
                            row.put(columns[i], cursor.getBlob(i));
                            break;
                        case Cursor.FIELD_TYPE_NULL:
                            row.put(columns[i], null);
                            break;
                        default:
                            row.put(columns[i], cursor.getString(i));
                    }
                }
                rows.add(row);
            }
        }
        return rows;
    }

    public void beginTransaction() {
        db.beginTransaction();
    }

    public void commitTransaction() {
        db.setTransactionSuccessful();
        db.endTransaction();
    }

    public void rollbackTransaction() {
        if (db.inTransaction()) {
            db.endTransaction();
        }
    }

    public String cipherVersion() {
        try (Cursor cursor = db.rawQuery("PRAGMA cipher_version", new Object[0])) {
            return cursor.moveToFirst() ? cursor.getString(0) : null;
        }
    }

    public boolean isOpen() {
        return db.isOpen();
    }

    public void close() {
        if (db.isOpen()) {
            db.close();
        }
    }

    /** True when the file starts with the plain SQLite header, i.e. it is NOT encrypted. */
    public static boolean hasPlaintextHeader(File file) throws IOException {
        if (!file.exists()) {
            return false;
        }
        byte[] header = new byte[PLAINTEXT_HEADER.length];
        try (FileInputStream in = new FileInputStream(file)) {
            int read = in.read(header);
            return read == header.length && Arrays.equals(header, PLAINTEXT_HEADER);
        }
    }

    public static boolean delete(File file) {
        return SQLiteDatabase.deleteDatabase(file);
    }

    private static void bind(SQLiteStatement statement, Object[] args) {
        for (int i = 0; i < args.length; i++) {
            Object value = args[i];
            int index = i + 1;
            if (value == null) {
                statement.bindNull(index);
            } else if (value instanceof byte[]) {
                statement.bindBlob(index, (byte[]) value);
            } else if (value instanceof Integer || value instanceof Long) {
                statement.bindLong(index, ((Number) value).longValue());
            } else if (value instanceof Number) {
                statement.bindDouble(index, ((Number) value).doubleValue());
            } else {
                statement.bindString(index, value.toString());
            }
        }
    }

    private static void closeQuietly(SQLiteDatabase db) {
        try {
            if (db != null && db.isOpen()) {
                db.close();
            }
        } catch (RuntimeException ignored) {
            // Closing after a failed open must not hide the original error.
        }
    }
}
