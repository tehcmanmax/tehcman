package dev.tehcman;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * Password hashing (PBKDF2-SHA256) and session tokens matching the Cloudflare Worker format:
 * {@code pbkdf2$<iterations>$<salt_b64>$<hash_b64>}.
 */
public final class Auth {
    private static final int ITER = 100_000;
    private static final int KEY_BITS = 256;
    private static final SecureRandom RNG = new SecureRandom();
    private static final Base64.Encoder B64 = Base64.getEncoder();
    private static final Base64.Decoder UNB64 = Base64.getDecoder();
    private static final Base64.Encoder B64_URL = Base64.getUrlEncoder().withoutPadding();

    private Auth() {}

    private static byte[] derive(String password, byte[] salt, int iter) {
        try {
            PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, iter, KEY_BITS);
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (Exception e) {
            throw new IllegalStateException("PBKDF2 failed", e);
        }
    }

    public static String hashPassword(String password) {
        byte[] salt = new byte[16];
        RNG.nextBytes(salt);
        return "pbkdf2$" + ITER + "$" + B64.encodeToString(salt) + "$" + B64.encodeToString(derive(password, salt, ITER));
    }

    public static boolean verifyPassword(String password, String stored) {
        if (stored == null) return false;
        String[] parts = stored.split("\\$");
        if (parts.length != 4 || !"pbkdf2".equals(parts[0])) return false;
        try {
            int iter = Integer.parseInt(parts[1]);
            byte[] got = derive(password, UNB64.decode(parts[2]), iter);
            byte[] want = UNB64.decode(parts[3]);
            return MessageDigest.isEqual(got, want);
        } catch (Exception e) {
            return false;
        }
    }

    public static String sha256(String s) {
        try {
            return B64.encodeToString(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 failed", e);
        }
    }

    public static String newToken() {
        byte[] buf = new byte[32];
        RNG.nextBytes(buf);
        return B64_URL.encodeToString(buf);
    }

    public static boolean safeEqual(String a, String b) {
        if (a == null || b == null) return false;
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }
}
