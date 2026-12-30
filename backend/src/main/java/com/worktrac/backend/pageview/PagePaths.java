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
            "/welcome", "/login", "/register", "/confirm-email", "/forgot-password", "/reset-password", "/join", "/secure-account",
            "/checkout-complete", "/billing-done",
            "/app/log", "/app/log/search", "/app/log/exercise", "/app/history", "/app/prs", "/app/routines",
            "/app/trends", "/app/settings", "/app/profile", "/app/roster", "/app/check-ins", "/app/body-weight", "/app/billing",
            "/app/help", "/app/contact", "/app/family");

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

    /** What every referrer off {@link #REFERRERS} is stored as. */
    static final String OTHER_REFERRER = "other";

    /**
     * The referrers kept by name: a site, and each host that stands for it. Like the page lists, a
     * fixed list, because the referrer is whatever the caller sends. Kept by its host, a spam host
     * became a row of its own (for 400 days), a line in the admin's top referrers, and a way to fill
     * the table one invented name at a time. A host matches its own entry and any subdomain of it
     * ("l.facebook.com" is facebook.com). Add a site here when one starts sending real visitors;
     * until then they show as {@value #OTHER_REFERRER}.
     */
    static final java.util.Map<String, String> REFERRERS = java.util.Map.ofEntries(
            // Search and answer engines. Google's country domains are matched separately below.
            java.util.Map.entry("google.com", "google.com"),
            java.util.Map.entry("bing.com", "bing.com"),
            java.util.Map.entry("duckduckgo.com", "duckduckgo.com"),
            java.util.Map.entry("yahoo.com", "yahoo.com"),
            java.util.Map.entry("ecosia.org", "ecosia.org"),
            java.util.Map.entry("search.brave.com", "search.brave.com"),
            java.util.Map.entry("kagi.com", "kagi.com"),
            java.util.Map.entry("startpage.com", "startpage.com"),
            java.util.Map.entry("qwant.com", "qwant.com"),
            java.util.Map.entry("baidu.com", "baidu.com"),
            java.util.Map.entry("yandex.com", "yandex.com"),
            java.util.Map.entry("yandex.ru", "yandex.com"),
            java.util.Map.entry("chatgpt.com", "chatgpt.com"),
            java.util.Map.entry("chat.openai.com", "chatgpt.com"),
            java.util.Map.entry("claude.ai", "claude.ai"),
            java.util.Map.entry("perplexity.ai", "perplexity.ai"),
            java.util.Map.entry("copilot.microsoft.com", "copilot.microsoft.com"),
            // Social and community sites.
            java.util.Map.entry("facebook.com", "facebook.com"),
            java.util.Map.entry("fb.com", "facebook.com"),
            java.util.Map.entry("instagram.com", "instagram.com"),
            java.util.Map.entry("threads.net", "threads.com"),
            java.util.Map.entry("threads.com", "threads.com"),
            java.util.Map.entry("x.com", "x.com"),
            java.util.Map.entry("twitter.com", "x.com"),
            java.util.Map.entry("t.co", "x.com"),
            java.util.Map.entry("bsky.app", "bsky.app"),
            java.util.Map.entry("reddit.com", "reddit.com"),
            java.util.Map.entry("linkedin.com", "linkedin.com"),
            java.util.Map.entry("lnkd.in", "linkedin.com"),
            java.util.Map.entry("youtube.com", "youtube.com"),
            java.util.Map.entry("youtu.be", "youtube.com"),
            java.util.Map.entry("pinterest.com", "pinterest.com"),
            java.util.Map.entry("tiktok.com", "tiktok.com"),
            java.util.Map.entry("news.ycombinator.com", "news.ycombinator.com"),
            java.util.Map.entry("producthunt.com", "producthunt.com"),
            java.util.Map.entry("github.com", "github.com"),
            // Where a link in an email or the App Store listing is opened.
            java.util.Map.entry("apps.apple.com", "apps.apple.com"),
            java.util.Map.entry("outlook.live.com", "outlook.com"),
            java.util.Map.entry("outlook.office.com", "outlook.com"));

    // google.co.uk, google.de, google.com.au ... -- one site, many hosts.
    private static final java.util.regex.Pattern GOOGLE_COUNTRY =
            java.util.regex.Pattern.compile("^(?:[a-z0-9-]+\\.)*google\\.(?:com?\\.)?[a-z]{2}$");

    /**
     * "https://www.Google.com/search?q=x" -> "google.com", "https://spam.example/" -> "other", and ""
     * when there was no referrer or it isn't an address.
     */
    static String referrerHost(String referrer) {
        if (referrer == null || referrer.isBlank()) {
            return "";
        }
        String host;
        try {
            host = java.net.URI.create(referrer.trim()).getHost();
        } catch (IllegalArgumentException e) {
            return "";
        }
        if (host == null) {
            return "";
        }
        host = host.toLowerCase(Locale.ROOT);
        if (host.endsWith(".")) {
            host = host.substring(0, host.length() - 1);
        }
        for (String candidate = host; ; ) {
            String site = REFERRERS.get(candidate);
            if (site != null) {
                return site;
            }
            int dot = candidate.indexOf('.');
            if (dot < 0) {
                break;
            }
            candidate = candidate.substring(dot + 1);
        }
        return GOOGLE_COUNTRY.matcher(host).matches() ? "google.com" : OTHER_REFERRER;
    }
}
