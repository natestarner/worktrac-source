package com.worktrac.backend.push;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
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
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.interfaces.ECPrivateKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Pushes through Apple's HTTP/2 API with a token (.p8) key (phase 6). The provider token is an ES256
 * JWT that Apple accepts for up to an hour and refuses if it is renewed more often than every 20
 * minutes, so one is kept for {@link #TOKEN_LIFETIME} and shared by every send on this replica.
 *
 * <p>What an answer means ({@code docs/architecture/follow-along.md}):
 * <ul>
 *   <li>200: sent.</li>
 *   <li>410, or 400 {@code BadDeviceToken} / {@code DeviceTokenNotForTopic}: the token will never work
 *       again (the app was deleted, or the token belongs to the other app). The caller forgets it.</li>
 *   <li>Anything else: thrown, so the outbox retries. A 403 is our key or token, and an invitation
 *       then falls back to email once the outbox gives up.</li>
 * </ul>
 */
@Component
public class ApnsPushSender implements PushSender {

    private static final Logger log = LoggerFactory.getLogger(ApnsPushSender.class);

    static final Duration TOKEN_LIFETIME = Duration.ofMinutes(40);
    /** An invitation is no use once the routine is over; Apple drops it rather than delivering it late. */
    static final Duration EXPIRES_AFTER = Duration.ofMinutes(30);

    private final PushProperties properties;
    private final Clock clock;
    private final HttpClient http;
    private final ObjectMapper json = new ObjectMapper();

    private String providerToken;
    private Instant providerTokenAt;

    public ApnsPushSender(PushProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
        this.http = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_2)
                .connectTimeout(properties.getTimeout())
                .build();
    }

    @Override
    public boolean isConfigured() {
        return properties.isConfigured();
    }

    @Override
    public Result send(String token, PushMessage message) {
        if (!isConfigured()) {
            throw new PushException("Push is not configured here");
        }
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(
                        properties.baseUrl() + "/3/device/" + URLEncoder.encode(token, StandardCharsets.UTF_8)))
                .timeout(properties.getTimeout())
                .header("authorization", "bearer " + providerToken())
                .header("apns-topic", properties.getTopic())
                .header("apns-push-type", "alert")
                .header("apns-priority", "10")
                .header("apns-expiration", String.valueOf(clock.instant().plus(EXPIRES_AFTER).getEpochSecond()))
                .header("content-type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(payload(message)));
        if (message.collapseId() != null) {
            request.header("apns-collapse-id", message.collapseId());
        }
        HttpResponse<String> response;
        try {
            response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new PushException("APNs unreachable", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new PushException("Interrupted sending a push", e);
        }
        int status = response.statusCode();
        String reason = reasonOf(response.body());
        if (status == 200) {
            return Result.SENT;
        }
        if (status == 410 || (status == 400 && ("BadDeviceToken".equals(reason) || "DeviceTokenNotForTopic".equals(reason)))) {
            return Result.DEAD_TOKEN;
        }
        if (status == 403 && "ExpiredProviderToken".equals(reason)) {
            synchronized (this) {
                providerToken = null;
            }
        }
        // Apple's reason is a short code ("TooManyRequests"), never a secret of ours.
        throw new PushException("APNs answered " + status + (reason == null ? "" : " " + reason));
    }

    String payload(PushMessage message) {
        Map<String, Object> alert = new LinkedHashMap<>();
        alert.put("title", message.title());
        alert.put("body", message.body());
        Map<String, Object> aps = new LinkedHashMap<>();
        aps.put("alert", alert);
        aps.put("sound", "default");
        Map<String, Object> root = new LinkedHashMap<>();
        root.put("aps", aps);
        // Read by the app's push listener (lib/native/push.js) when the notification is tapped.
        root.put("url", message.url());
        try {
            return json.writeValueAsString(root);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Push payload is not serializable", e);
        }
    }

    private String reasonOf(String body) {
        if (body == null || body.isBlank()) {
            return null;
        }
        try {
            return json.readTree(body).path("reason").asText(null);
        } catch (IOException e) {
            return null;
        }
    }

    private synchronized String providerToken() {
        Instant now = clock.instant();
        if (providerToken != null && providerTokenAt != null && now.isBefore(providerTokenAt.plus(TOKEN_LIFETIME))) {
            return providerToken;
        }
        try {
            SignedJWT jwt = new SignedJWT(
                    new JWSHeader.Builder(JWSAlgorithm.ES256).keyID(properties.getKeyId()).build(),
                    new JWTClaimsSet.Builder()
                            .issuer(properties.getTeamId())
                            .issueTime(Date.from(now))
                            .build());
            jwt.sign(new ECDSASigner(privateKey()));
            providerToken = jwt.serialize();
            providerTokenAt = now;
            log.info("Minted an APNs provider token");
            return providerToken;
        } catch (JOSEException e) {
            throw new PushException("Could not sign the APNs provider token", e);
        }
    }

    private ECPrivateKey privateKey() {
        String base64 = properties.getPrivateKey()
                .replace("\\n", "\n")
                .replaceAll("-----(BEGIN|END) PRIVATE KEY-----", "")
                .replaceAll("\\s", "");
        try {
            byte[] der = Base64.getDecoder().decode(base64);
            return (ECPrivateKey) KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(der));
        } catch (IllegalArgumentException | GeneralSecurityException | ClassCastException e) {
            // Never include the key, or any part of it, in the message.
            throw new PushException("The configured APNs key could not be read", e);
        }
    }
}
