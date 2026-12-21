package com.daybook.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import androidx.test.ext.junit.runners.AndroidJUnit4;

import com.daybook.app.security.KeystoreSealer;

import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;

/** Runs on a device or emulator: verifies the Android Keystore outer layer of the key vault. */
@RunWith(AndroidJUnit4.class)
public class KeystoreSealerTest {

    private static final String ALIAS = "daybook-test-key";

    @After
    public void tearDown() throws Exception {
        KeystoreSealer.delete(ALIAS);
    }

    @Test
    public void sealsAndOpens() throws Exception {
        byte[] plaintext = "vault document".getBytes(StandardCharsets.UTF_8);
        byte[] sealed = KeystoreSealer.seal(ALIAS, plaintext.clone());
        assertTrue(KeystoreSealer.exists(ALIAS));
        assertNotEquals("software", KeystoreSealer.securityLevel(ALIAS));
        assertArrayEquals(plaintext, KeystoreSealer.open(ALIAS, sealed));
    }

    @Test
    public void usesAFreshNonceEachTime() throws Exception {
        byte[] a = KeystoreSealer.seal(ALIAS, new byte[] {1, 2, 3});
        byte[] b = KeystoreSealer.seal(ALIAS, new byte[] {1, 2, 3});
        assertFalse(java.util.Arrays.equals(a, b));
    }

    @Test
    public void rejectsTamperedData() throws Exception {
        byte[] sealed = KeystoreSealer.seal(ALIAS, new byte[] {1, 2, 3});
        sealed[sealed.length - 1] ^= 1;
        assertThrows(GeneralSecurityException.class, () -> KeystoreSealer.open(ALIAS, sealed));
    }

    @Test
    public void reportsAMissingKey() throws Exception {
        byte[] sealed = KeystoreSealer.seal(ALIAS, new byte[] {1});
        KeystoreSealer.delete(ALIAS);
        assertThrows(KeystoreSealer.KeyMissingException.class, () -> KeystoreSealer.open(ALIAS, sealed));
    }
}
