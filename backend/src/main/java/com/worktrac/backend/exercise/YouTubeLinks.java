package com.worktrac.backend.exercise;

import java.net.URI;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The one reading of a YouTube link somebody pasted: which video, and where it starts. Only the id and the seconds
 * ever leave here, so whatever else a link carries is never stored, requested or played.
 */
public final class YouTubeLinks {

    /** The same rule as {@code frontend/public/embed/youtube.js}. */
    private static final Pattern VIDEO_ID = Pattern.compile("[A-Za-z0-9_-]{11}");
    private static final Pattern CLOCK = Pattern.compile("(?:(\\d{1,2})h)?(?:(\\d{1,4})m)?(?:(\\d{1,6})s?)?");
    private static final List<String> SHORT_HOSTS = List.of("youtu.be", "www.youtu.be");
    private static final List<String> HOSTS = List.of("youtube.com", "www.youtube.com", "m.youtube.com",
            "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com");
    /** The first part of a path that has the id next: youtube.com/shorts/ID. */
    private static final List<String> ID_FOLLOWS = List.of("shorts", "embed", "live", "v");
    private static final int LONGEST_LINK = 2000;
    private static final int LONGEST_VIDEO_SECONDS = 12 * 60 * 60;

    /** @param startSeconds null when it starts at the beginning */
    public record Video(String videoId, Integer startSeconds) {
    }

    private YouTubeLinks() {
    }

    static boolean isVideoId(String text) {
        return text != null && VIDEO_ID.matcher(text).matches();
    }

    /** The video a link names, or empty for anything that isn't a link to one YouTube video. */
    public static Optional<Video> parse(String pasted) {
        if (pasted == null || pasted.isBlank() || pasted.length() > LONGEST_LINK) {
            return Optional.empty();
        }
        String link = pasted.trim();
        if (!link.toLowerCase(Locale.ROOT).startsWith("http://") && !link.toLowerCase(Locale.ROOT).startsWith("https://")) {
            link = "https://" + link;
        }
        URI uri;
        try {
            uri = URI.create(link);
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
        String id = idIn(uri);
        if (!isVideoId(id)) {
            return Optional.empty();
        }
        return Optional.of(new Video(id, startOf(uri)));
    }

    /** The id of a video given as a link or as its bare id, for the admin portal. */
    public static Optional<String> idOf(String linkOrId) {
        String text = linkOrId == null ? "" : linkOrId.trim();
        return isVideoId(text) ? Optional.of(text) : parse(text).map(Video::videoId);
    }

    private static String idIn(URI uri) {
        if (uri.getHost() == null || uri.getPath() == null) {
            return null;
        }
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        List<String> path = Arrays.stream(uri.getPath().split("/")).filter(part -> !part.isEmpty()).toList();
        if (SHORT_HOSTS.contains(host)) {
            return path.size() == 1 ? path.get(0) : null;
        }
        if (!HOSTS.contains(host)) {
            return null;
        }
        if (path.size() == 1 && path.get(0).equals("watch")) {
            return parameter(uri.getRawQuery(), "v");
        }
        return path.size() == 2 && ID_FOLLOWS.contains(path.get(0)) ? path.get(1) : null;
    }

    // "t=1m30s", "t=90", "start=90", and the "#t=90" of older links. One that can't be read is no start, not a refusal.
    private static Integer startOf(URI uri) {
        for (String text : Arrays.asList(parameter(uri.getRawQuery(), "t"), parameter(uri.getRawQuery(), "start"),
                parameter(uri.getRawFragment(), "t"))) {
            Matcher clock = CLOCK.matcher(text == null ? "" : text);
            if (text != null && !text.isEmpty() && clock.matches()) {
                int seconds = number(clock.group(1)) * 3600 + number(clock.group(2)) * 60 + number(clock.group(3));
                return seconds > 0 && seconds <= LONGEST_VIDEO_SECONDS ? seconds : null;
            }
        }
        return null;
    }

    private static int number(String digits) {
        return digits == null ? 0 : Integer.parseInt(digits);
    }

    private static String parameter(String query, String name) {
        return query == null ? null : Arrays.stream(query.split("&"))
                .filter(pair -> pair.startsWith(name + "="))
                .map(pair -> pair.substring(name.length() + 1))
                .findFirst().orElse(null);
    }
}
