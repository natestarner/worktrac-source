package com.worktrac.backend.aiconnect;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jose.jwk.Curve;
import com.nimbusds.jose.jwk.ECKey;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import com.nimbusds.jose.proc.DefaultJOSEObjectTypeVerifier;
import com.nimbusds.jose.proc.JWSVerificationKeySelector;
import com.nimbusds.jose.proc.SecurityContext;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.nimbusds.jwt.proc.DefaultJWTProcessor;
import java.text.ParseException;
import java.time.Clock;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtIssuerValidator;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Component;

/**
 * Mints and checks the AI connector's access tokens.
 *
 * <p>ES256 JWTs (RFC 9068 profile: {@code typ: at+jwt}) signed with a key of their OWN, separate
 * from the app's HS256 session secret. That separation is what makes the rule "an AI token never
 * works on the app API, and an app token never works on /mcp" true by construction: each side can
 * verify only its own algorithm and key ({@code AiTokenSeparationTest} pins both directions).
 *
 * <p>Claims: {@code sub} = user id, {@code acc} = account id, {@code cid} = connection id,
 * {@code tv} = the user's token version at connect time, {@code scope}. Nothing about WHO may be
 * read is in the token -- that is re-decided on every call (AiCallerFilter), so a token can never
 * outlive a change to the household.
 */
@Component
public class AiTokenSigner {

    private static final Logger log = LoggerFactory.getLogger(AiTokenSigner.class);
    static final JOSEObjectType ACCESS_TOKEN_TYPE = new JOSEObjectType("at+jwt");

    private final AiConnectProperties properties;
    private final Clock clock;
    // Null when no key is configured: the connector then stays off whatever the switch says.
    private final ECKey key;

    public AiTokenSigner(AiConnectProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
        this.key = loadKey(properties);
    }

    private static ECKey loadKey(AiConnectProperties properties) {
        String configured = properties.getSigningKey();
        if (configured != null && !configured.isBlank()) {
            try {
                ECKey parsed = ECKey.parse(configured.trim());
                if (!parsed.isPrivate() || !Curve.P_256.equals(parsed.getCurve())) {
                    throw new IllegalStateException("app.ai-connect.signing-key must be a private P-256 JWK");
                }
                return parsed.getKeyID() != null ? parsed
                        : new ECKey.Builder(parsed).keyID(parsed.computeThumbprint().toString()).build();
            } catch (ParseException | JOSEException e) {
                // Fail the boot rather than run with a connector that cannot sign: a typo in the
                // secret would otherwise surface as every AI sign-in failing, far from its cause.
                throw new IllegalStateException("app.ai-connect.signing-key is not a valid JWK", e);
            }
        }
        if (properties.isDevGenerateKey()) {
            try {
                return new ECKeyGenerator(Curve.P_256).keyID("dev-" + UUID.randomUUID()).generate();
            } catch (JOSEException e) {
                throw new IllegalStateException("Could not generate a dev signing key", e);
            }
        }
        if (properties.isEnabled()) {
            log.warn("AI connector is switched on but app.ai-connect.signing-key is empty; it stays off.");
        }
        return null;
    }

    /** True when the connector can actually run: switched on AND able to sign. */
    public boolean ready() {
        return properties.isEnabled() && key != null;
    }

    /**
     * True when tokens can be minted and checked, whatever the switch says. Refresh keeps working
     * while the switch is off, so pausing the connector does not end everybody's connection -- the
     * tools answer "paused" instead, and switching back on needs no reconnect.
     */
    public boolean canSign() {
        return key != null;
    }

    public String mintAccessToken(long userId, long accountId, long connectionId, int tokenVersion,
                                  String scope) {
        requireKey();
        Instant now = clock.instant();
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .issuer(properties.getPublicBaseUrl())
                .audience(properties.mcpUrl())
                .subject(String.valueOf(userId))
                .issueTime(Date.from(now))
                .notBeforeTime(Date.from(now))
                .expirationTime(Date.from(now.plus(properties.getAccessTokenTtl())))
                .jwtID(UUID.randomUUID().toString())
                .claim("client_id", "huddle-ai")
                .claim("acc", accountId)
                .claim("cid", connectionId)
                .claim("tv", tokenVersion)
                .claim("scope", scope)
                .build();
        try {
            SignedJWT jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.ES256)
                    .type(ACCESS_TOKEN_TYPE).keyID(key.getKeyID()).build(), claims);
            jwt.sign(new ECDSASigner(key));
            return jwt.serialize();
        } catch (JOSEException e) {
            throw new IllegalStateException("Could not sign an AI access token", e);
        }
    }

    /** The public half, published at /oauth/jwks. Empty when there is no key. */
    public Map<String, Object> publicJwks() {
        if (key == null) return Map.of("keys", List.of());
        return new JWKSet(key.toPublicJWK()).toJSONObject(true);
    }

    /**
     * The decoder the /mcp filter chain uses: ES256 with this key only, {@code typ at+jwt}, our
     * issuer, the /mcp audience, and timestamps against the injected Clock. Anything else -- an
     * app session token included -- is a 401.
     */
    public JwtDecoder decoder() {
        DefaultJWTProcessor<SecurityContext> processor = new DefaultJWTProcessor<>();
        processor.setJWSTypeVerifier(new DefaultJOSEObjectTypeVerifier<>(ACCESS_TOKEN_TYPE));
        JWKSet keys = key == null ? new JWKSet() : new JWKSet(key.toPublicJWK());
        processor.setJWSKeySelector(new JWSVerificationKeySelector<>(JWSAlgorithm.ES256, new ImmutableJWKSet<>(keys)));
        // Spring's validators below do the time and claim checks, against our Clock.
        processor.setJWTClaimsSetVerifier((claims, context) -> { });
        NimbusJwtDecoder decoder = new NimbusJwtDecoder(processor);
        JwtTimestampValidator timestamps = new JwtTimestampValidator();
        timestamps.setClock(clock);
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                timestamps,
                new JwtIssuerValidator(properties.getPublicBaseUrl()),
                this::validateAudience));
        return decoder;
    }

    private OAuth2TokenValidatorResult validateAudience(Jwt jwt) {
        List<String> audience = Optional.ofNullable(jwt.getAudience()).orElse(List.of());
        if (audience.contains(properties.mcpUrl())) {
            return OAuth2TokenValidatorResult.success();
        }
        return OAuth2TokenValidatorResult.failure(
                new OAuth2Error("invalid_token", "This token was not issued for Huddle's MCP server.", null));
    }

    private void requireKey() {
        if (key == null) {
            throw new IllegalStateException("The AI connector has no signing key");
        }
    }
}
