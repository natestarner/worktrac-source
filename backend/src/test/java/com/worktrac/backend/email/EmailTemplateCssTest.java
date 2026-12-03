package com.worktrac.backend.email;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertTrue;

// Gmail strips CSS `transform`. The success emails' checkmark used to be two borders of a box
// rotated 45 degrees; in Gmail it rendered as an unrotated "L" (2026-11-13). Any shape built from a
// transform breaks the same way, so no email template may use one. `text-transform` is unaffected
// and allowed -- the lookbehind keeps it out of the match.
class EmailTemplateCssTest {

    private static final Pattern CSS_TRANSFORM = Pattern.compile("(?<![-\\w])transform\\s*:");

    @Test
    void noEmailTemplateUsesCssTransform() throws IOException {
        Resource[] templates = new PathMatchingResourcePatternResolver()
                .getResources("classpath:templates/email/*.html");
        assertTrue(templates.length >= 6, "expected to find the email templates, found " + templates.length);

        List<String> offenders = new ArrayList<>();
        for (Resource template : templates) {
            String html = new String(template.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            if (CSS_TRANSFORM.matcher(html).find()) {
                offenders.add(template.getFilename());
            }
        }
        assertTrue(offenders.isEmpty(), "CSS transform (stripped by Gmail) in: " + offenders);
    }

    // The plain notices (AI app connected, security notices, membership, account deleted) share
    // simple-notice.html. A fixed 600px card scrolled sideways on a phone whenever the mail app
    // didn't shrink it to fit (the AI-connected email, 2026-12-03); fluid up to 600px it never has
    // to be shrunk.
    @Test
    void theNoticeCardShrinksToAPhoneInsteadOfScrolling() throws IOException {
        String html = new String(new PathMatchingResourcePatternResolver()
                .getResource("classpath:templates/email/simple-notice.html").getInputStream().readAllBytes(),
                StandardCharsets.UTF_8);
        assertTrue(html.contains("class=\"email-card\" style=\"width:100%;max-width:600px;"),
                "simple-notice.html's card must be width:100% capped at max-width:600px");
        assertTrue(html.contains("@media only screen and (max-width:620px)"),
                "simple-notice.html must tighten its padding on a narrow screen");
    }
}
