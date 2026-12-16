package com.worktrac.backend.push;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Apple Push Notification service configuration (phase 6: the invitation to follow a family routine).
 * Every value empty by default: an environment without them sends no pushes, and every invitation
 * goes by email instead -- never an error. Set in the deploy repo (the key is a secret).
 *
 * <p>One key ("Huddle Push", team scoped, Sandbox & Production) serves both apps; the topic is the
 * app's bundle id, so lower names Huddle Lower's and production Huddle's. TestFlight and App Store
 * builds both get PRODUCTION device tokens, so {@code sandbox} is only for a build run from Xcode.
 */
@Component
@ConfigurationProperties(prefix = "app.push.apns")
public class PushProperties {

    private String keyId;

    private String teamId;

    /**
     * The .p8 key's PEM text. A secret. An env var that cannot hold newlines may carry them as the two
     * characters {@code \n}.
     */
    private String privateKey;

    /** {@code fitness.huddle.app} (production) or {@code fitness.huddle.app.lower} (lower). */
    private String topic;

    /** {@code production} (default) or {@code sandbox}. */
    private String environment = "production";

    private Duration timeout = Duration.ofSeconds(10);

    public boolean isConfigured() {
        return notBlank(keyId) && notBlank(teamId) && notBlank(privateKey) && notBlank(topic);
    }

    public String baseUrl() {
        return "sandbox".equalsIgnoreCase(environment)
                ? "https://api.sandbox.push.apple.com"
                : "https://api.push.apple.com";
    }

    private static boolean notBlank(String value) {
        return value != null && !value.isBlank();
    }

    public String getKeyId() {
        return keyId;
    }

    public void setKeyId(String keyId) {
        this.keyId = keyId;
    }

    public String getTeamId() {
        return teamId;
    }

    public void setTeamId(String teamId) {
        this.teamId = teamId;
    }

    public String getPrivateKey() {
        return privateKey;
    }

    public void setPrivateKey(String privateKey) {
        this.privateKey = privateKey;
    }

    public String getTopic() {
        return topic;
    }

    public void setTopic(String topic) {
        this.topic = topic;
    }

    public String getEnvironment() {
        return environment;
    }

    public void setEnvironment(String environment) {
        this.environment = environment;
    }

    public Duration getTimeout() {
        return timeout;
    }

    public void setTimeout(Duration timeout) {
        this.timeout = timeout;
    }
}
