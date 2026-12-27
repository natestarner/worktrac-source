package com.worktrac.backend.routine;

import java.security.SecureRandom;
import java.util.regex.Pattern;

/**
 * The code in a share link, app.huddle.fitness/r/{code} for a routine and /p/{code} for a program: 10 characters of base62 from SecureRandom,
 * about 8 x 10^17 possibilities, so a link can't be guessed even before the rate limit
 * (SharedRoutineRateLimiter). The client's afterSignIn.js accepts exactly this shape.
 */
public final class ShareCodes {

    static final int LENGTH = 10;
    private static final String ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    private static final Pattern SHAPE = Pattern.compile("^[A-Za-z0-9]{" + LENGTH + "}$");
    private static final SecureRandom RANDOM = new SecureRandom();

    private ShareCodes() {
    }

    public static String next() {
        char[] code = new char[LENGTH];
        for (int i = 0; i < LENGTH; i++) {
            code[i] = ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length()));
        }
        return new String(code);
    }

    /** Anything else is answered as an unknown link without a query. */
    public static boolean looksValid(String code) {
        return code != null && SHAPE.matcher(code).matches();
    }
}
