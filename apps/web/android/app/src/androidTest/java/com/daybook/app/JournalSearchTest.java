package com.daybook.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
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
import java.util.List;
import java.util.Map;

/**
 * Runs on a device or emulator: the journal's full-text search (FTS5 with the
 * unicode61 tokenizer, kept in step by triggers) works inside SQLCipher and its
 * index is encrypted with the rest of the file. The statements match
 * packages/database/src/schema/002-journal.ts.
 */
@RunWith(AndroidJUnit4.class)
public class JournalSearchTest {

    private static final String[] SCHEMA = {
        "CREATE TABLE journal_entries (id TEXT PRIMARY KEY, title TEXT, body TEXT NOT NULL)",
        "CREATE VIRTUAL TABLE journal_search USING fts5("
            + "entry_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2')",
        "CREATE TRIGGER journal_entries_search_insert AFTER INSERT ON journal_entries BEGIN\n"
            + "  INSERT INTO journal_search (entry_id, title, body)\n"
            + "  VALUES (new.id, coalesce(new.title, ''), new.body);\n"
            + "END",
        "CREATE TRIGGER journal_entries_search_update AFTER UPDATE OF title, body ON journal_entries BEGIN\n"
            + "  DELETE FROM journal_search WHERE entry_id = old.id;\n"
            + "  INSERT INTO journal_search (entry_id, title, body)\n"
            + "  VALUES (new.id, coalesce(new.title, ''), new.body);\n"
            + "END",
        "CREATE TRIGGER journal_entries_search_delete AFTER DELETE ON journal_entries BEGIN\n"
            + "  DELETE FROM journal_search WHERE entry_id = old.id;\n"
            + "END",
    };

    private File file;
    private EncryptedDatabase db;

    private static byte[] randomRawKey() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder hex = new StringBuilder("x'");
        for (byte b : bytes) {
            hex.append(String.format("%02x", b));
        }
        return hex.append("'").toString().getBytes(StandardCharsets.US_ASCII);
    }

    private List<Map<String, Object>> search(String match) {
        return db.query(
            "SELECT entry_id FROM journal_search WHERE journal_search MATCH ? ORDER BY entry_id",
            new Object[] {match});
    }

    @Before
    public void setUp() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        file = context.getDatabasePath("journal-search-test.db");
        EncryptedDatabase.delete(file);
        db = EncryptedDatabase.open(file, randomRawKey());
        for (String statement : SCHEMA) {
            db.execute(statement, new Object[0]);
        }
    }

    @After
    public void tearDown() {
        if (db != null && db.isOpen()) {
            db.close();
        }
        EncryptedDatabase.delete(file);
    }

    @Test
    public void findsWordsByPrefixIgnoringCaseAndAccents() {
        db.execute("INSERT INTO journal_entries VALUES (?, ?, ?)",
            new Object[] {"a", "Café by the harbour", "Gulls over the WATER."});
        db.execute("INSERT INTO journal_entries VALUES (?, ?, ?)",
            new Object[] {"b", null, "Library afternoon."});

        assertEquals(1, search("\"cafe\"*").size());
        assertEquals(1, search("\"wat\"*").size());
        assertEquals(1, search("\"libr\"*").size());
        assertEquals(0, search("\"volcano\"*").size());

        List<Map<String, Object>> snippet = db.query(
            "SELECT snippet(journal_search, -1, char(2), char(3), '…', 14) AS s "
                + "FROM journal_search WHERE journal_search MATCH ?",
            new Object[] {"\"water\"*"});
        assertTrue(String.valueOf(snippet.get(0).get("s")).contains("\u0002WATER\u0003"));
    }

    @Test
    public void triggersKeepTheIndexInStepWithEdits() {
        db.execute("INSERT INTO journal_entries VALUES (?, ?, ?)", new Object[] {"a", "Harbour", "Gulls"});
        db.execute("UPDATE journal_entries SET body = ? WHERE id = ?", new Object[] {"Herons", "a"});
        assertEquals(0, search("\"gulls\"").size());
        assertEquals(1, search("\"herons\"").size());

        db.execute("DELETE FROM journal_entries WHERE id = ?", new Object[] {"a"});
        assertEquals(0, search("\"herons\"").size());
        List<Map<String, Object>> rows = db.query("SELECT count(*) AS n FROM journal_search", new Object[0]);
        assertEquals(0L, ((Number) rows.get(0).get("n")).longValue());
    }

    @Test
    public void keepsTheSearchIndexEncrypted() throws Exception {
        db.execute("INSERT INTO journal_entries VALUES (?, ?, ?)",
            new Object[] {"a", "Diary", "SEARCHABLE-MARKER quietly"});
        db.close();

        byte[] contents = new byte[(int) file.length()];
        try (FileInputStream in = new FileInputStream(file)) {
            assertEquals(contents.length, in.read(contents));
        }
        String raw = new String(contents, StandardCharsets.ISO_8859_1);
        assertFalse(raw.contains("SEARCHABLE-MARKER"));
        assertFalse(raw.toLowerCase().contains("searchable"));
        assertFalse(EncryptedDatabase.hasPlaintextHeader(file));
    }
}
