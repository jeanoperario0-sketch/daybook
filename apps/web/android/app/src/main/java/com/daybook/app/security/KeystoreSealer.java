package com.daybook.app.security;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;
import android.security.keystore.StrongBoxUnavailableException;

import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Seals small records with an AES-256-GCM key held by Android Keystore. The
 * key is generated inside Keystore (StrongBox when the device has it, else the
 * TEE), is non-exportable, and is usable only while the device is unlocked.
 * Output layout: 12-byte nonce, then ciphertext with 16-byte tag.
 */
public final class KeystoreSealer {

    /** The Keystore key is missing (deleted, or app data restored to another device). */
    public static final class KeyMissingException extends Exception {
        public KeyMissingException() {
            super("The device key is missing.");
        }
    }

    private static final String PROVIDER = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private KeystoreSealer() {}

    private static KeyStore keyStore() throws GeneralSecurityException {
        try {
            KeyStore store = KeyStore.getInstance(PROVIDER);
            store.load(null);
            return store;
        } catch (java.io.IOException e) {
            throw new GeneralSecurityException("Android Keystore is unavailable.", e);
        }
    }

    private static SecretKey existingKey(String alias) throws GeneralSecurityException {
        KeyStore.Entry entry = keyStore().getEntry(alias, null);
        return entry instanceof KeyStore.SecretKeyEntry ? ((KeyStore.SecretKeyEntry) entry).getSecretKey() : null;
    }

    private static SecretKey generate(String alias, boolean strongBox) throws GeneralSecurityException {
        KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(
            alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            spec.setUnlockedDeviceRequired(true);
            spec.setIsStrongBoxBacked(strongBox);
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
        generator.init(spec.build());
        return generator.generateKey();
    }

    private static SecretKey keyForSealing(String alias) throws GeneralSecurityException {
        SecretKey key = existingKey(alias);
        if (key != null) {
            return key;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                return generate(alias, true);
            } catch (StrongBoxUnavailableException e) {
                return generate(alias, false);
            }
        }
        return generate(alias, false);
    }

    public static byte[] seal(String alias, byte[] plaintext) throws GeneralSecurityException {
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, keyForSealing(alias));
            byte[] iv = cipher.getIV();
            byte[] ciphertext = cipher.doFinal(plaintext);
            byte[] out = new byte[iv.length + ciphertext.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(ciphertext, 0, out, iv.length, ciphertext.length);
            return out;
        } finally {
            Arrays.fill(plaintext, (byte) 0);
        }
    }

    /** Throws AEADBadTagException (a GeneralSecurityException) if the data was altered. */
    public static byte[] open(String alias, byte[] sealed) throws GeneralSecurityException, KeyMissingException {
        SecretKey key = existingKey(alias);
        if (key == null) {
            throw new KeyMissingException();
        }
        if (sealed.length < IV_BYTES + TAG_BITS / 8) {
            throw new GeneralSecurityException("Sealed data is too short.");
        }
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, Arrays.copyOfRange(sealed, 0, IV_BYTES)));
        return cipher.doFinal(sealed, IV_BYTES, sealed.length - IV_BYTES);
    }

    public static boolean exists(String alias) throws GeneralSecurityException {
        return existingKey(alias) != null;
    }

    public static void delete(String alias) throws GeneralSecurityException {
        KeyStore store = keyStore();
        if (store.containsAlias(alias)) {
            store.deleteEntry(alias);
        }
    }

    /** Where the key lives: "strongbox", "tee", "software" or "unknown". */
    @SuppressWarnings("deprecation")
    public static String securityLevel(String alias) throws GeneralSecurityException {
        SecretKey key = existingKey(alias);
        if (key == null) {
            return "unknown";
        }
        SecretKeyFactory factory = SecretKeyFactory.getInstance(key.getAlgorithm(), PROVIDER);
        KeyInfo info = (KeyInfo) factory.getKeySpec(key, KeyInfo.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            switch (info.getSecurityLevel()) {
                case KeyProperties.SECURITY_LEVEL_STRONGBOX:
                    return "strongbox";
                case KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT:
                    return "tee";
                case KeyProperties.SECURITY_LEVEL_SOFTWARE:
                    return "software";
                default:
                    return "unknown";
            }
        }
        return info.isInsideSecureHardware() ? "tee" : "software";
    }
}
