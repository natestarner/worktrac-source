package com.worktrac.backend.pageview;

import java.util.Locale;
import java.util.Set;

/**
 * The pages a count may be kept for. A fixed list, so an anonymous caller can add to counts but can
 * never invent a row: anything else is dropped. Add a page here when the site or the app gains one.
 *
 * <p>App pages are route patterns, never real paths: an exercise's screen is
 * {@code /app/log/exercise} whatever its id, so no id ever reaches the table. The admin portal is
 * deliberately absent.
 */
final class PagePaths {

    static final Set<String> MARKETING = Set.of(
            "/", "/pricing", "/for-trainers", "/support", "/family-safety", "/privacy", "/terms", "/not-found");

    static final Set<String> APP = Set.of(
            "/login", "/register", "/confirm-email", "/forgot-password", "/reset-password", "/join",
            "/checkout-complete", "/billing-done",
            "/app/log", "/app/log/search", "/app/log/exercise", "/app/history", "/app/prs", "/app/routines",
            "/app/trends", "/app/settings", "/app/profile", "/app/roster", "/app/check-ins", "/app/billing",
            "/app/help", "/app/contact");

    private PagePaths() {
    }

    /** The page as stored, or null when it is not one we count. Accepts "/pricing.html" and "/pricing/". */
    static String normalize(String source, String page) {
        if (page == null || page.length() > 100) {
            return null;
        }
        String value = page.toLowerCase(Locale.ROOT);
        if (value.endsWith(".html")) {
            value = value.substring(0, value.length() - ".html".length());
        }
        if (value.equals("/index")) {
            value = "/";
        }
        if (value.length() > 1 && value.endsWith("/")) {
            value = value.substring(0, value.length() - 1);
        }
        if ("/404".equals(value)) {
            value = "/not-found";
        }
        Set<String> allowed = "MARKETING".equals(source) ? MARKETING : "APP".equals(source) ? APP : Set.of();
        return allowed.contains(value) ? value : null;
    }

    /** "https://www.Google.com/search?q=x" -> "google.com"; "" when absent or unparseable. */
    static String referrerHost(String referrer) {
        if (referrer == null || referrer.isBlank()) {
            return "";
        }
        try {
            String host = java.net.URI.create(referrer.trim()).getHost();
            if (host == null) {
                return "";
            }
            host = host.toLowerCase(Locale.ROOT);
            if (host.startsWith("www.")) {
                host = host.substring(4);
            }
            if (!host.matches("[a-z0-9.-]{1,100}")) {
                return "";
            }
            return host;
        } catch (IllegalArgumentException e) {
            return "";
        }
    }
}
