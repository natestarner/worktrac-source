package com.worktrac.backend.aiconnect;

import java.net.URI;
import java.net.URISyntaxException;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Component;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Which AI apps may connect, and where a sign-in may send someone afterwards.
 *
 * <p>⚠️ THIS IS THE "NAMED AI APPS ONLY" RULE (Claude, ChatGPT and Grok). AI apps register
 * themselves (OAuth dynamic client registration, RFC 7591) because that is how they connect to a
 * server, but a registration is refused unless EVERY callback it asks for is either one of those
 * apps' published callbacks ({@code app.ai-connect.allowed-redirect-uris}, exact match) or a
 * loopback address on the person's own computer (Claude Code; RFC 8252, any port). So no
 * registration can ever send a person's sign-in to somebody else's website -- the phishing risk
 * that open registration has to defend against does not exist here.
 *
 * <p>Adding another app (Gemini, Le Chat, ...) is a curated step, never "accept any https
 * callback": its exact published callback goes on the list, it gets a {@link Kind} (name and
 * mark), and the consent page, Settings, the help, huddle.fitness/ai and the privacy policy name
 * it. docs/architecture/ai-connector.md, "Adding an AI app".
 */
@Component
public class AiClientRegistry {

    private static final Set<String> LOOPBACK_HOSTS = Set.of("localhost", "127.0.0.1", "[::1]", "::1");
    private static final int MAX_REDIRECT_URIS = 5;
    private static final int MAX_NAME = 100;
    private static final TypeReference<List<String>> STRING_LIST = new TypeReference<>() {
    };

    /** Who an app is, for the consent page and Settings. */
    public enum Kind {
        CLAUDE("claude", "Claude"),
        CHATGPT("chatgpt", "ChatGPT"),
        GROK("grok", "Grok"),
        LOCAL("local", null);

        private final String wire;
        private final String displayName;

        Kind(String wire, String displayName) {
            this.wire = wire;
            this.displayName = displayName;
        }

        public String wire() {
            return wire;
        }

        public static Kind fromWire(String wire) {
            for (Kind kind : values()) {
                if (kind.wire.equals(wire)) return kind;
            }
            return LOCAL;
        }

        /**
         * "Claude", "ChatGPT", "Grok", or a local app's own name marked as such ("Claude Code (on this
         * computer)"). ⚠️ A local app NAMES ITSELF, so without the mark one could call itself "Claude"
         * on the consent page. Its callback can only ever reach the person's own computer, but the
         * name must still not claim to be the hosted app.
         */
        public String displayName(String clientName) {
            return displayName != null ? displayName : clientName + " (on this computer)";
        }
    }

    public record Registered(String clientId, String clientName, List<String> redirectUris, Kind kind) {
    }

    private final AiConnectProperties properties;
    private final AiConnectStore store;
    private static final ObjectMapper JSON = new ObjectMapper();
    private final Clock clock;

    public AiClientRegistry(AiConnectProperties properties, AiConnectStore store, Clock clock) {
        this.properties = properties;
        this.store = store;
        this.clock = clock;
    }

    private static String toJson(List<String> uris) {
        try {
            return JSON.writeValueAsString(uris);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private static List<String> fromJson(String json) {
        try {
            return JSON.readValue(json, STRING_LIST);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Unreadable redirect_uris", e);
        }
    }

    /** A refusal the registration endpoint turns into RFC 7591's 400. */
    public static class RegistrationRefused extends RuntimeException {
        private final String error;

        RegistrationRefused(String error, String description) {
            super(description);
            this.error = error;
        }

        public String error() {
            return error;
        }
    }

    public Registered register(List<String> redirectUris, String clientName) {
        if (redirectUris == null || redirectUris.isEmpty() || redirectUris.size() > MAX_REDIRECT_URIS) {
            throw new RegistrationRefused("invalid_redirect_uri", "Register between 1 and 5 redirect_uris.");
        }
        List<String> accepted = new ArrayList<>();
        for (String uri : redirectUris) {
            if (!isAllowedCallback(uri)) {
                throw new RegistrationRefused("invalid_redirect_uri",
                        "Huddle connects to Claude, ChatGPT and Grok only. This callback is not one of theirs: " + uri);
            }
            accepted.add(uri);
        }
        String name = clientName == null || clientName.isBlank() ? "AI app" : clientName.strip();
        if (name.length() > MAX_NAME) name = name.substring(0, MAX_NAME);
        String clientId = AiSecrets.newPublicId();
        store.insertClient(clientId, name, toJson(accepted), clock.instant());
        return new Registered(clientId, name, accepted, kindOf(accepted));
    }

    public Optional<Registered> find(String clientId) {
        if (clientId == null || clientId.isBlank() || clientId.length() > 64) return Optional.empty();
        return store.findClient(clientId).map(row -> {
            List<String> uris = fromJson(row.redirectUrisJson());
            return new Registered(row.clientId(), row.clientName(), uris, kindOf(uris));
        });
    }

    /**
     * True when {@code requested} is one of the client's registered callbacks: an exact match, or
     * for a loopback callback, the same URL on any port (RFC 8252 7.3 -- the app picks a free port
     * each time it runs).
     */
    public boolean matchesRegistered(Registered client, String requested) {
        if (requested == null) return false;
        for (String registered : client.redirectUris()) {
            if (registered.equals(requested)) return true;
            if (isLoopback(registered) && isLoopback(requested) && sameIgnoringPort(registered, requested)) {
                return true;
            }
        }
        return false;
    }

    boolean isAllowedCallback(String uri) {
        if (uri == null || uri.length() > 500) return false;
        if (properties.getAllowedRedirectUris().contains(uri)) return true;
        return isLoopback(uri);
    }

    static boolean isLoopback(String uri) {
        try {
            URI parsed = new URI(uri);
            return "http".equals(parsed.getScheme()) && parsed.getHost() != null
                    && LOOPBACK_HOSTS.contains(parsed.getHost().toLowerCase(Locale.ROOT))
                    && parsed.getRawFragment() == null && parsed.getRawUserInfo() == null;
        } catch (URISyntaxException e) {
            return false;
        }
    }

    private static boolean sameIgnoringPort(String a, String b) {
        try {
            URI x = new URI(a);
            URI y = new URI(b);
            return x.getScheme().equals(y.getScheme())
                    && x.getHost().equalsIgnoreCase(y.getHost())
                    && java.util.Objects.equals(x.getRawPath(), y.getRawPath())
                    && java.util.Objects.equals(x.getRawQuery(), y.getRawQuery());
        } catch (URISyntaxException e) {
            return false;
        }
    }

    static Kind kindOf(List<String> redirectUris) {
        for (String uri : redirectUris) {
            String host = hostOf(uri);
            if (host == null) continue;
            if (host.equals("claude.ai") || host.equals("claude.com") || host.endsWith(".claude.ai")
                    || host.endsWith(".claude.com")) {
                return Kind.CLAUDE;
            }
            if (host.equals("chatgpt.com") || host.endsWith(".chatgpt.com") || host.equals("openai.com")
                    || host.endsWith(".openai.com")) {
                return Kind.CHATGPT;
            }
            // Grok's web app (grok.com). Only its exact published callback can register at all;
            // this only names what registered.
            if (host.equals("grok.com") || host.endsWith(".grok.com")) {
                return Kind.GROK;
            }
        }
        return Kind.LOCAL;
    }

    /** The domain a callback goes to, shown on the consent page beside the app's name. */
    static String hostOf(String uri) {
        try {
            String host = new URI(uri).getHost();
            return host == null ? null : host.toLowerCase(Locale.ROOT);
        } catch (URISyntaxException e) {
            return null;
        }
    }
}
