package com.worktrac.backend.pageview;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.worktrac.backend.ratelimit.PageViewRateLimiter;
import com.worktrac.backend.security.ClientIpResolver;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * {@code POST /public/page-views}: the marketing site and the web app each send one small beacon
 * per page opened ({@code navigator.sendBeacon}), and this adds one to that page's count for the day.
 * Anonymous by construction -- see V114 for what is and isn't kept.
 *
 * <p><b>Why outside {@code /api}.</b> CORS is registered for {@code /api/**} from
 * {@code CORS_ALLOWED_ORIGINS}, which does not (and should not need to) include the marketing site.
 * A beacon sent as {@code text/plain} needs no preflight and reads no response, so it needs no CORS
 * grant at all -- only a path no CORS configuration claims, which this is. Nobody can READ anything
 * from it cross-origin; it answers 204 with no body whatever was sent.
 *
 * <p><b>Abuse.</b> Anyone can call it, so only allowlisted pages count (PagePaths), callers are
 * rate-limited per IP and globally (PageViewRateLimiter; the IP is never stored), and a self-declared
 * crawler is ignored. The worst a caller can do is inflate a number, which is why the portal labels
 * these counts approximate.
 *
 * <p>Exempt from {@code @RequiresPermission} (HandlerPermissionCoverageTest), like the webhooks: it is
 * permitAll in SecurityConfig and reads or writes nothing that belongs to anyone.
 */
@RestController
public class PageViewController {

    private static final Pattern CRAWLER = Pattern.compile("bot|crawl|spider|slurp");
    private static final int MAX_BODY = 2000;

    private final PageViewCounter counter;
    private final PageViewRateLimiter rateLimiter;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public PageViewController(PageViewCounter counter, PageViewRateLimiter rateLimiter) {
        this.counter = counter;
        this.rateLimiter = rateLimiter;
    }

    @PostMapping("/public/page-views")
    public ResponseEntity<Void> count(@RequestBody(required = false) String body, HttpServletRequest request) {
        try {
            countIfValid(body, request);
        } catch (RuntimeException ignored) {
            // A malformed beacon is not counted, and is told nothing different.
        }
        return ResponseEntity.noContent().build();
    }

    private void countIfValid(String body, HttpServletRequest request) {
        if (body == null || body.length() > MAX_BODY || looksLikeACrawler(request.getHeader("User-Agent"))) {
            return;
        }
        JsonNode json;
        try {
            json = objectMapper.readTree(body);
        } catch (IOException e) {
            return;
        }
        String source = text(json, "source");
        String page = PagePaths.normalize(source, text(json, "page"));
        if (page == null) {
            return;
        }
        // Only the marketing site says where a visitor came from; inside the app it would be noise.
        String referrerHost = "MARKETING".equals(source) ? PagePaths.referrerHost(text(json, "referrer")) : "";
        if (!rateLimiter.tryConsume(ClientIpResolver.resolveClientIp(request))) {
            return;
        }
        counter.count(source, page, referrerHost);
    }

    private static boolean looksLikeACrawler(String userAgent) {
        return userAgent == null || CRAWLER.matcher(userAgent.toLowerCase(Locale.ROOT)).find();
    }

    private static String text(JsonNode json, String field) {
        JsonNode value = json == null ? null : json.get(field);
        return value == null || !value.isTextual() ? null : value.asText();
    }
}
