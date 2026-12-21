package com.daybook.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import com.daybook.app.database.EncryptedDatabase;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** Runs on a device or emulator: verifies SQLCipher encryption of the native database. */
@RunWith(AndroidJUnit4.class)
public class EncryptedDatabaseTest {

    private File file;

    private static String randomRawKey() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder hex = new StringBuilder("x'");
        for (byte b : bytes) {
            hex.append(String.format("%02x", b));
        }
        return hex.append("'").toString();
    }

    private static byte[] keyBytes(String rawKey) {
        return rawKey.getBytes(StandardCharsets.US_ASCII);
    }

    @Before
    public void setUp() {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        file = context.getDatabasePath("encryption-test.db");
        EncryptedDatabase.delete(file);
    }

    @After
    public void tearDown() {
        EncryptedDatabase.delete(file);
    }

    @Test
    public void writesAnEncryptedFileThatReopensWithTheSameKey() throws Exception {
        String key = randomRawKey();
        EncryptedDatabase db = EncryptedDatabase.open(file, keyBytes(key));
        db.execute("CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT NOT NULL)", new Object[0]);
        db.execute("INSERT INTO notes VALUES (?, ?)", new Object[] {"a", "PLAINTEXT-MARKER frozen lake"});
        assertNotNull(db.cipherVersion());
        db.close();

        assertFalse("file must not start with the SQLite header", EncryptedDatabase.hasPlaintextHeader(file));
        byte[] contents = new byte[(int) file.length()];
        try (FileInputStream in = new FileInputStream(file)) {
            assertEquals(contents.length, in.read(contents));
        }
        String raw = new String(contents, StandardCharsets.ISO_8859_1);
        assertFalse(raw.contains("PLAINTEXT-MARKER"));
        assertFalse(raw.contains("CREATE TABLE"));

        EncryptedDatabase reopened = EncryptedDatabase.open(file, keyBytes(key));
        List<Map<String, Object>> rows = reopened.query("SELECT body FROM notes", new Object[0]);
        assertEquals("PLAINTEXT-MARKER frozen lake", rows.get(0).get("body"));
        reopened.close();
    }

    @Test
    public void refusesTheWrongKey() throws Exception {
        EncryptedDatabase db = EncryptedDatabase.open(file, keyBytes(randomRawKey()));
        db.execute("CREATE TABLE t (x INTEGER)", new Object[0]);
        db.close();
        assertThrows(EncryptedDatabase.WrongKeyException.class,
            () -> EncryptedDatabase.open(file, keyBytes(randomRawKey())));
    }

    @Test
    public void zeroesTheKeyBufferAfterOpening() throws Exception {
        byte[] key = keyBytes(randomRawKey());
        EncryptedDatabase.open(file, key).close();
        byte[] zeros = new byte[key.length];
        assertArrayEquals(zeros, key);
    }

    @Test
    public void enforcesForeignKeysAndRollsBack() throws Exception {
        EncryptedDatabase db = EncryptedDatabase.open(file, keyBytes(randomRawKey()));
        db.executeBatch(Arrays.asList(
            "CREATE TABLE parent (id TEXT PRIMARY KEY)",
            "CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL REFERENCES parent (id))"));
        assertThrows(RuntimeException.class,
            () -> db.execute("INSERT INTO child VALUES ('c', 'missing')", new Object[0]));

        db.beginTransaction();
        db.execute("INSERT INTO parent VALUES ('p')", new Object[0]);
        db.rollbackTransaction();
        assertEquals(0L, db.query("SELECT count(*) AS n FROM parent", new Object[0]).get(0).get("n"));

        db.beginTransaction();
        db.execute("INSERT INTO parent VALUES ('p')", new Object[0]);
        db.commitTransaction();
        assertEquals(1L, db.query("SELECT count(*) AS n FROM parent", new Object[0]).get(0).get("n"));
        assertTrue(db.isOpen());
        db.close();
    }

    @Test
    public void passesIntegrityCheck() throws Exception {
        EncryptedDatabase db = EncryptedDatabase.open(file, keyBytes(randomRawKey()));
        db.execute("CREATE TABLE t (x INTEGER)", new Object[0]);
        assertEquals("ok", db.query("PRAGMA integrity_check", new Object[0]).get(0).get("integrity_check"));
        assertTrue("cipher_integrity_check reports no errors", db.query("PRAGMA cipher_integrity_check", new Object[0]).isEmpty());
        db.close();
    }
}
