package com.worktrac.backend.aiconnect;

import java.util.List;

/**
 * An AI app (Claude, ChatGPT, Grok, or an app on the person's own computer) was just given read access
 * to a household's training. The login that approved it is emailed at its own address, the way
 * Google and GitHub tell you when a third-party app gets into your account.
 *
 * <p>⚠️ <b>A security control, not a courtesy.</b> A stolen session can approve a connection, and
 * from then on an AI app outside the household reads the children's training with no sign on any
 * device but the Settings list. Published from inside {@link AiOAuthService#approve}'s
 * transaction, after every check has passed, so a refused, expired or denied request sends nothing
 * (registration-and-email.md, "Security notices").
 *
 * @param appName          what the consent page called it: "Claude", "ChatGPT", "Grok", or a local app's
 *                         own name already marked "(on this computer)" ({@link AiClientRegistry.Kind}).
 * @param appKind          the wire value ("claude", "chatgpt", "grok", "local"). A local app names
 *                         itself, so the email never lets that name stand alone as its heading.
 * @param people           the names of whose training it can read, in the order they were chosen.
 * @param occurredAtMillis epoch millis: the outbox's ObjectMapper has no java.time module.
 */
public record AiAppConnectedEvent(
        String email,
        String appName,
        String appKind,
        String householdName,
        List<String> people,
        long occurredAtMillis) {
}
