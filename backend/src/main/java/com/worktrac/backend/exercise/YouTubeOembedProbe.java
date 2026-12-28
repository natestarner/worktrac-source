package com.worktrac.backend.exercise;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * Checks a YouTube video through YouTube's public oEmbed endpoint -- the same lookup a site makes
 * to show a link preview. No API key, no quota, nothing about the person.
 *
 * <p>What the answers mean:
 * <ul>
 *   <li>200 -- public or unlisted, and embeddable (measured 2026-11-06 against a real id).</li>
 *   <li>400 -- no such video (measured the same day: a well-formed id that does not exist answers
 *       400, not 404; our request is fixed-format, so a 400 can only be about the video).</li>
 *   <li>401 / 403 -- embedding turned off, or a private video; 404 -- removed. These follow
 *       YouTube's oEmbed behaviour as documented by others and were NOT reproduced here, which is
 *       why only a definite answer acts and anything else is UNKNOWN.</li>
 *   <li>anything else, or no answer -- UNKNOWN. A YouTube outage must never hide every video.</li>
 * </ul>
 *
 * <p>{@link #lookUp} asks with the {@code /shorts/} form of the link, the one form that gives a Short its real, tall
 * shape. It answers for any video: a wide one comes back wide (measured 2026-12-28, 113 by 200 against 200 by 113).
 */
@Component
public class YouTubeOembedProbe implements VideoAvailabilityProbe {

    private static final Logger log = LoggerFactory.getLogger(YouTubeOembedProbe.class);

    private final ObjectMapper objectMapper = new ObjectMapper();

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    @Override
    public Availability check(String videoId) {
        return ask(videoId, "https://www.youtube.com/watch?v=").availability();
    }

    @Override
    public Details lookUp(String videoId) {
        return ask(videoId, "https://www.youtube.com/shorts/");
    }

    // Only an 11-character id is ever looked up, so nothing in a row or a request can turn this into a request for
    // anything else.
    private Details ask(String videoId, String form) {
        if (!YouTubeLinks.isVideoId(videoId)) {
            return new Details(Availability.UNAVAILABLE, null, false);
        }
        URI uri = URI.create("https://www.youtube.com/oembed?format=json&url="
                + URLEncoder.encode(form + videoId, StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(15)).GET().build();
        try {
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            return switch (response.statusCode()) {
                case 200 -> read(response.body());
                case 400, 401, 403, 404 -> new Details(Availability.UNAVAILABLE, null, false);
                default -> new Details(Availability.UNKNOWN, null, false);
            };
        } catch (IOException e) {
            log.info("Video check for {} got no answer: {}", videoId, e.getMessage());
            return new Details(Availability.UNKNOWN, null, false);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return new Details(Availability.UNKNOWN, null, false);
        }
    }

    // A 200 is the answer about the video whatever its body holds, as it was before the body was read.
    private Details read(String body) {
        try {
            JsonNode json = objectMapper.readTree(body);
            return new Details(Availability.AVAILABLE, json.path("author_name").asText(null),
                    json.path("height").asInt() > json.path("width").asInt());
        } catch (JsonProcessingException e) {
            return new Details(Availability.AVAILABLE, null, false);
        }
    }
}
