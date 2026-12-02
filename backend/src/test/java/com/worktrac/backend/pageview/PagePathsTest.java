package com.worktrac.backend.pageview;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

// The referrer is whatever an anonymous caller sends, so only listed sites are kept by name.
// AdminAuthorizationTest covers the same rule through the real endpoint.
class PagePathsTest {

    @Test
    void aListedSiteIsKeptByItsOwnNameWhicheverOfItsHostsSentTheVisitor() {
        assertThat(PagePaths.referrerHost("https://www.Google.com/search?q=huddle")).isEqualTo("google.com");
        assertThat(PagePaths.referrerHost("https://www.google.co.uk/")).isEqualTo("google.com");
        assertThat(PagePaths.referrerHost("https://www.google.com.au/")).isEqualTo("google.com");
        assertThat(PagePaths.referrerHost("https://l.facebook.com/l.php?u=x")).isEqualTo("facebook.com");
        assertThat(PagePaths.referrerHost("https://t.co/abc")).isEqualTo("x.com");
        assertThat(PagePaths.referrerHost("https://old.reddit.com/r/fitness")).isEqualTo("reddit.com");
        assertThat(PagePaths.referrerHost("https://chatgpt.com/")).isEqualTo("chatgpt.com");
        assertThat(PagePaths.referrerHost("https://google.com./")).isEqualTo("google.com");
    }

    @Test
    void everyOtherHostIsStoredAsOther() {
        assertThat(PagePaths.referrerHost("https://cheap-pills.example/")).isEqualTo("other");
        assertThat(PagePaths.referrerHost("https://a1b2c3.spam.example/")).isEqualTo("other");
        // A listed name inside another host is not that site.
        assertThat(PagePaths.referrerHost("https://google.com.evil.example/")).isEqualTo("other");
        assertThat(PagePaths.referrerHost("https://notgoogle.de/")).isEqualTo("other");
        assertThat(PagePaths.referrerHost("https://max.com/")).isEqualTo("other");
    }

    @Test
    void noReferrerOrSomethingThatIsNotAnAddressIsNone() {
        assertThat(PagePaths.referrerHost(null)).isEmpty();
        assertThat(PagePaths.referrerHost("  ")).isEmpty();
        assertThat(PagePaths.referrerHost("not a url at all")).isEmpty();
        assertThat(PagePaths.referrerHost("mailto:someone@example.com")).isEmpty();
    }
}
