package com.worktrac.backend.exercise;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** Every form of a YouTube link somebody might paste, and everything that isn't one. */
class YouTubeLinksTest {

    @ParameterizedTest
    @CsvSource(nullValues = "none", value = {
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ, none",
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=95s, 95",
            "https://www.youtube.com/watch?app=desktop&v=aqz-KE-bpKQ&t=1m30s&list=PL123, 90",
            "https://youtu.be/aqz-KE-bpKQ?si=abcDEF123&t=12, 12",
            "https://youtu.be/aqz-KE-bpKQ, none",
            "youtu.be/aqz-KE-bpKQ, none",
            "'  m.youtube.com/watch?v=aqz-KE-bpKQ  ', none",
            "https://youtube.com/shorts/aqz-KE-bpKQ?feature=share, none",
            "https://www.youtube.com/embed/aqz-KE-bpKQ?start=30, 30",
            "https://www.youtube.com/live/aqz-KE-bpKQ?t=1h2m3s, 3723",
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ#t=40, 40",
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=0, none",
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=soon, none",
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=999999s, none"})
    void aLinkNamesOneVideoAndWhereItStarts(String link, Integer start) {
        assertThat(YouTubeLinks.parse(link)).contains(new YouTubeLinks.Video("aqz-KE-bpKQ", start));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "squats", "aqz-KE-bpKQ", "https://vimeo.com/123456789",
            "https://www.youtube.com/@somebody", "https://www.youtube.com/playlist?list=PLabcdefghijk",
            "https://www.youtube.com/watch?v=tooshort", "https://www.youtube.com/watch?v=aqz-KE-bpKQx",
            "https://youtube.com.example.com/watch?v=aqz-KE-bpKQ", "https://example.com/?u=https://youtu.be/aqz-KE-bpKQ",
            "https://www.youtube.com/redirect/aqz-KE-bpKQ", "javascript:alert(1)//youtu.be/aqz-KE-bpKQ",
            "https://youtu.be/aqz KE-bpKQ"})
    void anythingElseIsNoVideo(String text) {
        assertThat(YouTubeLinks.parse(text)).isEmpty();
    }

    @Test
    void theAdminPortalAlsoTakesABareId() {
        assertThat(YouTubeLinks.idOf(" aqz-KE-bpKQ ")).contains("aqz-KE-bpKQ");
        assertThat(YouTubeLinks.idOf("https://youtu.be/aqz-KE-bpKQ")).contains("aqz-KE-bpKQ");
        assertThat(YouTubeLinks.idOf("squats")).isEmpty();
        assertThat(YouTubeLinks.idOf(null)).isEmpty();
    }
}
