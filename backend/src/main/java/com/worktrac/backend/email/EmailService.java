package com.worktrac.backend.email;

import com.azure.communication.email.EmailClient;
import com.azure.communication.email.EmailClientBuilder;
import com.azure.communication.email.models.EmailMessage;
import com.azure.communication.email.models.EmailSendResult;
import com.azure.communication.email.models.EmailSendStatus;
import com.azure.core.models.ResponseError;
import com.azure.core.util.polling.LongRunningOperationStatus;
import com.azure.core.util.polling.PollResponse;
import com.azure.core.util.polling.SyncPoller;
import com.worktrac.backend.billing.BillingPlan;
import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.registrationaudit.RegistrationAuditService;
import com.worktrac.backend.registrationaudit.RegistrationEventType;
import com.worktrac.backend.account.AccountDeletedEvent;
import com.worktrac.backend.aiconnect.AiAppConnectedEvent;
import com.worktrac.backend.aiconnect.AiClientRegistry;
import com.worktrac.backend.user.EmailChangedEvent;
import com.worktrac.backend.user.SecurityNoticeEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);

    // ACS normally confirms a send in a second or two. See send() for why this is bounded at all,
    // and for what happens when it runs out.
    static final Duration SEND_TIMEOUT = Duration.ofMinutes(2);

    private final EmailClient emailClient;
    private final RegistrationAuditService auditService;
    private final String senderAddress;
    private final String membershipInviteTemplate;
    private final String simpleNoticeTemplate;
    private final String emailChangeCodeTemplate;
    private final String appUrl;
    // ⚠️ `appUrl` (APP_EMAIL_APP_URL) is configured in every environment as a full "open the app
    // here" link, NOT a bare origin -- lower and production both carry `.../app/log` (confirmed
    // live in both via `az containerapp show`, 2026-09-08). The three oldest callers below use it
    // exactly that way, verbatim, and that is correct: they just want to open the app somewhere
    // reasonable. `appOrigin` is for the OTHER shape of caller -- one building its OWN path, which
    // `appUrl + "/whatever"` cannot do safely once appUrl already carries one. `joinUrl` did exactly
    // that and produced `.../app/log/join?...`, a path no route matches; the SPA's catch-all sent it
    // to `/` -> `/app/log` -> (unauthenticated) `/login`, with nothing on screen explaining why. Same
    // bug, same fix, in `sendInviteAccepted`'s `/app/profile` CTA.
    private final String appOrigin;
    private final String logoUrl;
    private final int codeExpirationMinutes;
    private final String verificationCodeTemplate;
    private final String registrationSuccessTemplate;
    private final String passwordResetCodeTemplate;
    private final String passwordResetSuccessTemplate;
    private final Pattern e2eNoopRecipientPattern;

    @Autowired
    public EmailService(EmailProperties properties, RegistrationAuditService auditService) {
        this(properties, new EmailClientBuilder()
                .connectionString(properties.getConnectionString())
                .buildClient(), auditService);
    }

    // Tests hand in a stubbed EmailClient to drive send()'s three outcomes without a real ACS call.
    EmailService(EmailProperties properties, EmailClient emailClient, RegistrationAuditService auditService) {
        this.emailClient = emailClient;
        this.auditService = auditService;
        this.senderAddress = properties.getSenderAddress();
        this.appUrl = properties.getAppUrl();
        this.appOrigin = originOf(appUrl);
        this.logoUrl = appOrigin + "/email/logo.png";
        this.codeExpirationMinutes = properties.getCodeExpirationMinutes();
        this.verificationCodeTemplate = loadTemplate("templates/email/verification-code.html");
        this.registrationSuccessTemplate = loadTemplate("templates/email/registration-success.html");
        this.passwordResetCodeTemplate = loadTemplate("templates/email/password-reset-code.html");
        this.passwordResetSuccessTemplate = loadTemplate("templates/email/password-reset-success.html");
        this.membershipInviteTemplate = loadTemplate("templates/email/membership-invite.html");
        this.simpleNoticeTemplate = loadTemplate("templates/email/simple-notice.html");
        this.emailChangeCodeTemplate = loadTemplate("templates/email/email-change-code.html");
        String noopPattern = properties.getE2eNoopRecipientPattern();
        this.e2eNoopRecipientPattern = (noopPattern == null || noopPattern.isBlank())
                ? null
                : Pattern.compile(noopPattern);
    }

    // Returns the ACS messageId -- the correlation key RegistrationEmailEventListener records
    // alongside VERIFICATION_EMAIL_SENT so a later Event Grid delivery report (which only
    // carries a messageId, not this email's context) can be matched back to this send.
    public String sendVerificationCode(String toEmail, String code) {
        String html = verificationCodeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{CODE_PART_1}}", code.substring(0, 3))
                .replace("{{CODE_PART_2}}", code.substring(3))
                .replace("{{EXPIRATION_MINUTES}}", String.valueOf(codeExpirationMinutes));

        return send(toEmail, "Your Huddle verification code", plainTextVerificationCode(code), html);
    }

    public String sendRegistrationSuccess(String toEmail) {
        String html = registrationSuccessTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{APP_URL}}", appUrl);

        return send(toEmail, "You're all set! Your Huddle account is confirmed",
                "Your Huddle account is confirmed and ready to go. Open the app: " + appUrl, html);
    }

    public String sendPasswordResetCode(String toEmail, String code) {
        String html = passwordResetCodeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{CODE_PART_1}}", code.substring(0, 3))
                .replace("{{CODE_PART_2}}", code.substring(3))
                .replace("{{EXPIRATION_MINUTES}}", String.valueOf(codeExpirationMinutes));

        return send(toEmail, "Your Huddle password reset code", plainTextPasswordResetCode(code), html);
    }

    /**
     * Invites someone to take over a person in a household as their own login.
     *
     * <p>⚠️ <b>The BODY differs by whether the recipient already has a Huddle account; nothing the
     * OWNER sees does.</b> That asymmetry is the whole design — see
     * {@code MembershipInviteService}'s class comment for why an owner-visible difference would be
     * a user-enumeration oracle. Here it is only about giving the recipient the right instruction:
     * one of them needs to choose a password, the other already has one.
     *
     * <p>Carries the transparency sentence — what the owner can and cannot do — because a member's
     * first contact with this feature is this email, not the app. It says the same thing the
     * Profile page does, deliberately.
     */
    public String sendMembershipInvite(String toEmail, String personName, String accountName,
                                        String accountNoun, String ownerName, String joinUrl,
                                        boolean recipientHasAccount) {
        // ⚠️ These two sentences are now LITERALLY TRUE, and they were not always. The
        // already-have-an-account branch has said "sign in with the password you already use"
        // since it was written, while the screen behind the link offered one password field to
        // everybody and the server ignored whatever an existing address typed into it -- handing
        // over a full session on the strength of the emailed link alone. The email described the
        // right design before the code implemented it; /join and AuthService.acceptInvite now
        // match it. Keep the two halves in step: this branch is the promise the sign-in screen
        // keeps.
        String actionSentence = recipientHasAccount
                ? "Open the link below and sign in with the password you already use for Huddle."
                : "Open the link below to choose a password and finish setting up your login.";
        String buttonLabel = recipientHasAccount ? "Join " + accountName : "Set up my login";

        String html = membershipInviteTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{JOIN_URL}}", joinUrl)
                .replace("{{ACTION_SENTENCE}}", actionSentence)
                .replace("{{BUTTON_LABEL}}", buttonLabel)
                // Every one of these is somebody's typed text reaching an HTML document, so it is
                // escaped rather than interpolated raw. OWNER_NAME and PERSON_NAME are person
                // names and HOUSEHOLD_NAME is an account name -- all free text the household chose.
                .replace("{{PERSON_NAME}}", escapeHtml(personName))
                .replace("{{HOUSEHOLD_NAME}}", escapeHtml(accountName))
                .replace("{{OWNER_NAME}}", escapeHtml(ownerName))
                // ⚠️ Only the NOUN moves with the tier. The sentence it sits in -- and above all
                // "They cannot see or set your password" -- is the same on every plan, because it
                // is a promise rather than a description. Escaped like the rest even though it is
                // ours, so the template has exactly one rule.
                .replace("{{ACCOUNT_NOUN}}", escapeHtml(accountNoun == null ? "household" : accountNoun));

        String plain = ownerName + " set up a Huddle login for you as " + personName
                + " in " + accountName + ". " + actionSentence + " " + joinUrl
                + "  This link expires in 7 days. " + ownerName + " can see your workouts and can"
                + " remove your login, but cannot see or set your password.";

        return send(toEmail, ownerName + " set up a Huddle login for you", plain, html);
    }

    // Minimal, and deliberately not a dependency: these values land in attribute-free text nodes
    // in the template above, so the five XML predefined entities are the whole exposure. Ampersand
    // first, or it would double-escape the others.
    private static String escapeHtml(String value) {
        if (value == null) return "";
        return value.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }

    /**
     * To the new member, once they have joined: which household, and the way out.
     *
     * <p>Carries the one-click exit deliberately. Being added to somebody else's household with no
     * visible way to leave is the shape of a trap regardless of intent, and this is the message
     * they will still have in their inbox months later when they want it.
     */
    public String sendAddedToHousehold(String toEmail, String personName, String accountName,
                                        String ownerName) {
        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", escapeHtml("You're in " + accountName))
                .replace("{{BODY}}", escapeHtml("You're now logging as " + personName + " in "
                        + accountName + ". " + ownerName + " can see your workouts and can remove"
                        + " your login, but cannot see or set your password.")
                        + "<br><br>You can leave this household at any time from Profile &rarr; "
                        + "Leave household.")
                .replace("{{CTA_URL}}", appUrl)
                .replace("{{CTA_LABEL}}", "Open Huddle");

        return send(toEmail, "You've joined " + accountName + " on Huddle",
                "You're now logging as " + personName + " in " + accountName + ". "
                        + ownerName + " can see your workouts and can remove your login, but cannot"
                        + " see or set your password. You can leave at any time from Profile."
                        + " Open Huddle: " + appUrl,
                html);
    }

    /**
     * To the OWNER, when an invitation is accepted, NAMING the address that accepted it.
     *
     * <p>⚠️ This is the typo detector, and the reason it is not optional. A mistyped invite gives a
     * stranger read access to the household's whole training history — visibility is forced on for
     * Plus/Family — and nothing else in the system would ever surface it. The address has to be in
     * the message; "somebody accepted" would be useless.
     */
    public String sendInviteAccepted(String toEmail, String memberEmail, String personName,
                                      String accountName) {
        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", escapeHtml(personName + " has a login now"))
                .replace("{{BODY}}", escapeHtml(memberEmail) + " accepted your invitation and can now"
                        + " sign in as " + escapeHtml(personName) + " in "
                        + escapeHtml(accountName) + ".<br><br>If that address is not who you meant"
                        + " to invite, remove the login from Profile &rarr; Logins straight away —"
                        + " they can see everyone's workouts.")
                .replace("{{CTA_URL}}", appOrigin + "/app/profile")
                .replace("{{CTA_LABEL}}", "Review logins");

        return send(toEmail, personName + " accepted their Huddle login",
                memberEmail + " accepted your invitation and can now sign in as " + personName
                        + " in " + accountName + ". If that is not who you meant to invite, remove"
                        + " the login from Profile > Logins straight away -- they can see everyone's"
                        + " workouts. " + appOrigin + "/app/profile",
                html);
    }

    /**
     * To the person who lost access.
     *
     * <p>⚠️ A security control, not a courtesy. Without it they are silently signed out, and their
     * queued offline writes can then never land — see {@code offline-internals.md}. They deserve to
     * know that before they wonder where their sets went.
     */
    /**
     * What a deleted login loses, in the same words on every surface: this email, the remove dialog
     * ({@code PeopleSection}) and the handbook (Duet loop 3, round 1's F6).
     */
    static final String LOGIN_PARTS = "its email address, password and Apple or Google sign-in";

    /** "household", or on a practice "practice or household": where else a login can belong. */
    static String otherPlaces(String accountNoun) {
        return accountNoun == null || "household".equals(accountNoun) ? "household" : accountNoun + " or household";
    }

    public String sendLoginRevoked(String toEmail, String accountName, String ownerName,
                                    boolean wasOnlyAnInvitation, boolean loginDeleted, String accountNoun) {
        String noun = accountNoun == null || accountNoun.isBlank() ? "household" : accountNoun;
        String heading = wasOnlyAnInvitation
                ? "Your invitation to " + accountName + " was withdrawn"
                : "Your login for " + accountName + " was removed";
        String body = wasOnlyAnInvitation
                ? ownerName + " withdrew the invitation to join " + accountName + ". Nothing was"
                        + " set up, and there is nothing you need to do."
                : ownerName + " removed your login for " + accountName + ". Your workouts stay in"
                        + " that " + noun + " — they were never yours to take with you — and anything"
                        + " you logged on a device that was offline may not have synced before"
                        + " access ended. "
                        + (loginDeleted
                                ? "You weren't in any other " + otherPlaces(noun) + ", so we deleted your"
                                        + " Huddle login: " + LOGIN_PARTS + "."
                                : "Your Huddle account and any other households are unaffected.");
        if (wasOnlyAnInvitation && loginDeleted) {
            body = body + " You weren't in any other " + otherPlaces(noun) + ", so we deleted your Huddle"
                    + " login: " + LOGIN_PARTS + ".";
        }

        // A deleted login gets no "Open Huddle": it would open a sign-in that can only fail
        // (sendAccountDeleted's rule).
        String template = loginDeleted
                ? simpleNoticeTemplate.replaceAll("(?s)<!--CTA-->.*?<!--/CTA-->", "")
                : simpleNoticeTemplate;
        String html = template
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", escapeHtml(heading))
                .replace("{{BODY}}", escapeHtml(body))
                .replace("{{CTA_URL}}", appUrl)
                .replace("{{CTA_LABEL}}", "Open Huddle");

        return send(toEmail, heading, loginDeleted ? body : body + " " + appUrl, html);
    }

    // US-style and in UTC: the server does not know the reader's time zone, and a time with no zone
    // would be a guess dressed as a fact. Saying "UTC" outright is the honest version.
    private static final DateTimeFormatter NOTICE_TIME =
            DateTimeFormatter.ofPattern("MMMM d, yyyy 'at' h:mm a 'UTC'", Locale.US).withZone(ZoneOffset.UTC);

    // The one remedy that works for every login whatever went wrong: a reset proves the MAILBOX,
    // sets a password even on an Apple / Google-only login, and signs out every device.
    private static final String RESET_IF_NOT_YOU = "If this wasn't you, reset your password right away with"
            + " <b>Forgot password?</b> on the Huddle sign-in screen. That signs out every device.";

    /**
     * To the login whose sign-in changed ({@link SecurityNoticeEvent}): what changed, when, and what
     * to do if it wasn't them. The pattern Google, Apple and banks use, kept deliberately plain —
     * no device, no location, and no link that does anything but open the app, because a security
     * email carrying a sign-in link is exactly the shape phishing copies.
     */
    public String sendSecurityNotice(SecurityNoticeEvent event) {
        String when = NOTICE_TIME.format(Instant.ofEpochMilli(event.occurredAtMillis()));
        String provider = escapeHtml(event.providerName() == null ? "Your sign-in" : event.providerName());

        String heading;
        String body;
        switch (event.kind()) {
            case PASSWORD_CHANGED -> {
                heading = "Your Huddle password was changed";
                body = "The password for your Huddle login was changed on " + when + ", and every other"
                        + " device signed in to it was signed out.<br><br>" + RESET_IF_NOT_YOU;
            }
            case PASSWORD_ADDED -> {
                heading = "A password was added to your Huddle login";
                body = "A password was added to your Huddle login on " + when + ", so you can now also sign"
                        + " in with your email and that password. Every other device signed in to it was"
                        + " signed out.<br><br>" + RESET_IF_NOT_YOU;
            }
            case SIGN_IN_CONNECTED -> {
                heading = provider + " was connected to your Huddle login";
                // Not the usual remedy: a reset would leave somebody else's connected account able
                // to sign in. Disconnecting removes it AND signs every other device out.
                body = provider + " can now sign you in to Huddle. It was connected on " + when + ".<br><br>"
                        + "If this wasn't you, somebody else's " + provider + " account may be able to sign"
                        + " in to your Huddle login. Sign in, go to <b>Profile &rarr; Sign in with</b> and"
                        + " disconnect " + provider + " (that signs out every other device), then change"
                        + " your password.";
            }
            case SIGN_IN_DISCONNECTED -> {
                heading = provider + " was disconnected from your Huddle login";
                body = provider + " no longer signs you in to Huddle. It was disconnected on " + when
                        + ", and every other device signed in to your login was signed out.<br><br>"
                        + RESET_IF_NOT_YOU;
            }
            case SIGN_IN_TURNED_OFF_AT_APPLE -> {
                heading = "Sign in with Apple was turned off for Huddle";
                body = "Sign in with Apple stopped signing you in to Huddle on " + when + ", because it"
                        + " was turned off in your Apple ID settings. Every device signed in to Huddle"
                        + " was signed out, and your workouts are unaffected.<br><br>"
                        + (event.stillHasWayIn()
                                ? "You can still sign in to Huddle another way."
                                : "To sign in again, use <b>Forgot password?</b> on the Huddle sign-in"
                                        + " screen to set a password.");
            }
            default -> throw new IllegalArgumentException("Unknown security notice " + event.kind());
        }

        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", heading)
                .replace("{{BODY}}", body)
                .replace("{{CTA_URL}}", appUrl)
                .replace("{{CTA_LABEL}}", "Open Huddle");

        String plain = unescapeHtml(body.replace("<br><br>", "\n\n").replace("<b>", "").replace("</b>", "")
                .replace("&rarr;", "→")) + "\n\n" + appUrl;
        return send(event.email(), unescapeHtml(heading), plain, html);
    }

    /** The code that proves a new sign-in email (EmailChangeService.start / resend), to that address. */
    public String sendEmailChangeCode(String toEmail, String code) {
        String html = emailChangeCodeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{CODE_PART_1}}", code.substring(0, 3))
                .replace("{{CODE_PART_2}}", code.substring(3))
                .replace("{{EXPIRATION_MINUTES}}", String.valueOf(codeExpirationMinutes));

        return send(toEmail, "Your Huddle email confirmation code",
                "Your code to confirm this as your Huddle email is " + code + ". It expires in "
                        + codeExpirationMinutes + " minutes. Didn't ask for this? Ignore this email: nothing"
                        + " changes unless the code is entered.",
                html);
    }

    /**
     * The "This wasn't me" link in the old address's notice.
     *
     * <p>⚠️ Built on {@code appOrigin}, never bare {@code appUrl}: it appends its own path (see
     * {@link #joinUrl}).
     */
    public String secureAccountUrl(Long changeId, String rawToken) {
        return appOrigin + "/secure-account?c=" + URLEncoder.encode(String.valueOf(changeId), StandardCharsets.UTF_8)
                + "&t=" + URLEncoder.encode(rawToken, StandardCharsets.UTF_8);
    }

    /**
     * To the OLD address after a login's email changed ({@link EmailChangedEvent}).
     *
     * <p>⚠️ <b>The one security email whose button does something other than open the app</b>, and
     * deliberately: from the moment the change is made, this inbox can no longer sign in or reset the
     * password, so "use Forgot password" (every other notice's remedy) would go to whoever made the
     * change. The link is the remedy: it puts this address back, sets a new password and signs
     * every device out. It asks for no password and signs nobody in, and it says in words where it
     * goes, so it does not take the shape phishing copies (a "sign in to keep your account" link).
     * The new address is masked: whoever reads this inbox only needs to recognise it.
     */
    public String sendEmailChangedNotice(EmailChangedEvent event) {
        String when = NOTICE_TIME.format(Instant.ofEpochMilli(event.occurredAtMillis()));
        String masked = escapeHtml(com.worktrac.backend.user.EmailChangeService.mask(event.newEmail()));
        String support = "<a href=\"mailto:" + SUPPORT_EMAIL + "\">" + SUPPORT_EMAIL + "</a>";
        String url = secureAccountUrl(event.changeId(), event.rawSecureToken());
        String heading = "Your Huddle email was changed";
        String body = "The email for your Huddle login was changed to <b>" + masked + "</b> on " + when
                + ". This address no longer signs in, and every other device signed in was signed out.<br><br>"
                + "If this wasn't you, use the button below within 7 days. It puts this address back,"
                + " has you choose a new password, removes any Apple or Google sign-in connected since,"
                + " and signs out every device and connected AI app. It doesn't sign you in or ask for"
                + " your old password.<br><br>"
                + "If you made this change, there's nothing to do. Questions? Email " + support + ".";

        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", heading)
                .replace("{{BODY}}", body)
                .replace("{{CTA_URL}}", url)
                .replace("{{CTA_LABEL}}", "This wasn't me: secure my account");

        String plain = unescapeHtml(body.replace("<br><br>", "\n\n").replace("<b>", "").replace("</b>", "")
                .replace("use the button below", "open this link")
                .replaceAll("<a href=\"mailto:[^\"]*\">([^<]*)</a>", "$1"))
                + "\n\nThis wasn't me: " + url;
        return send(event.oldEmail(), heading, plain, html);
    }

    /** To the NEW address once the change is made: it is now the way in. */
    public String sendEmailChangedConfirmation(EmailChangedEvent event) {
        String when = NOTICE_TIME.format(Instant.ofEpochMilli(event.occurredAtMillis()));
        String heading = "This is now your Huddle email";
        String body = "Your Huddle login now signs in with this address. The change was made on " + when
                + ", and every other device signed in was signed out, along with any connected AI apps."
                + "<br><br>We also told your old address, in case the change wasn't yours.<br><br>"
                + RESET_IF_NOT_YOU;

        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", heading)
                .replace("{{BODY}}", body)
                .replace("{{CTA_URL}}", appUrl)
                .replace("{{CTA_LABEL}}", "Open Huddle");

        String plain = unescapeHtml(body.replace("<br><br>", "\n\n").replace("<b>", "").replace("</b>", ""))
                + "\n\n" + appUrl;
        return send(event.newEmail(), heading, plain, html);
    }

    // Where somebody whose account is gone can still reach a person: the address the marketing
    // site's Support page, Terms and Privacy Policy publish. In-app Contact Us needs a login.
    static final String SUPPORT_EMAIL = "support@huddle.fitness";

    /**
     * To every login that had a way into a household that was just deleted
     * ({@link AccountDeletedEvent}): what went, when, that it cannot be undone, and who to tell if
     * it wasn't them.
     *
     * <p>Plain like {@link #sendSecurityNotice}, with one difference: no "Open Huddle" button for a
     * login that no longer exists, since it would open a sign-in that can only fail. The only
     * address offered is support's, never a link that signs in.
     */
    public String sendAccountDeleted(AccountDeletedEvent event) {
        String when = NOTICE_TIME.format(Instant.ofEpochMilli(event.occurredAtMillis()));
        String name = event.accountName() == null || event.accountName().isBlank()
                ? "Your Huddle account" : escapeHtml(event.accountName());
        String support = "<a href=\"mailto:" + SUPPORT_EMAIL + "\">" + SUPPORT_EMAIL + "</a>";

        String heading;
        StringBuilder body = new StringBuilder();
        if (event.youDeletedIt()) {
            heading = "Your Huddle account was deleted";
            body.append(name).append(" was permanently deleted on ").append(when)
                    .append(", with every person, workout and routine in it. This can't be undone.");
            switch (event.billing()) {
                case WEB_CANCELLED -> body.append("<br><br>Your paid plan was cancelled with it, and you won't be"
                        + " charged again.");
                case STORE_STILL_BILLING -> body.append("<br><br><b>Your App Store subscription is still active.</b>"
                        + " Apple bills it, so deleting the account can't stop it: cancel it on your iPhone or"
                        + " iPad in <b>Settings &rarr; your name &rarr; Subscriptions</b>.");
                case NONE -> { }
                default -> throw new IllegalArgumentException("Unknown billing " + event.billing());
            }
            body.append("<br><br>")
                    .append(event.loginRemains()
                            ? "Your login still signs you in to your other households on Huddle."
                            : "Your login was deleted with it.")
                    .append("<br><br>If you didn't do this, somebody else could sign in as you. Email ")
                    .append(support).append(" right away.");
        } else {
            heading = name.equals("Your Huddle account")
                    ? "A Huddle account you belonged to was deleted"
                    : name + " was deleted from Huddle";
            body.append(name.equals("Your Huddle account") ? "A Huddle account you belonged to" : name)
                    .append(" was permanently deleted by its owner on ").append(when)
                    .append(", with every person, workout and routine in it, including yours there.")
                    .append(" This can't be undone.<br><br>")
                    .append(event.loginRemains()
                            ? "Your login still signs you in to your other households on Huddle."
                            : "Your login was deleted with it, since it wasn't part of any other household.")
                    .append("<br><br>If this is unexpected, email ").append(support).append(".");
        }

        // A login that was deleted gets no "Open Huddle": it would open a sign-in that can only fail.
        String template = event.loginRemains()
                ? simpleNoticeTemplate
                : simpleNoticeTemplate.replaceAll("(?s)<!--CTA-->.*?<!--/CTA-->", "");
        String html = template
                .replace("{{CTA_URL}}", appUrl)
                .replace("{{CTA_LABEL}}", "Open Huddle")
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", heading)
                .replace("{{BODY}}", body.toString());

        String plain = unescapeHtml(body.toString().replace("<br><br>", "\n\n").replace("<b>", "")
                .replace("</b>", "").replace("&rarr;", "→")
                .replaceAll("<a href=\"mailto:[^\"]*\">([^<]*)</a>", "$1"))
                + (event.loginRemains() ? "\n\n" + appUrl : "");
        return send(event.email(), unescapeHtml(heading), plain, html);
    }

    /**
     * To the login that just connected an AI app ({@link AiAppConnectedEvent}): which app, whose
     * training it can read, when, how to stop it, and what to do if it wasn't them.
     *
     * <p>Plain like {@link #sendSecurityNotice}, with the same single remedy: a password reset. Here
     * it is the complete one, not just the usual one -- a reset bumps the login's token version,
     * which signs out every device AND ends every AI connection that login made
     * ({@code AiCallerFilter} re-checks it on every call). Disconnecting in Settings would leave a
     * stolen session free to connect again.
     *
     * <p>⚠️ An app on the person's own computer NAMES ITSELF, so its name never stands alone as the
     * heading (or the subject line): a self-chosen "Huddle Security" would otherwise arrive looking
     * like mail from us. It appears in the body, marked "(on this computer)", escaped like every
     * name here.
     */
    public String sendAiAppConnected(AiAppConnectedEvent event) {
        String when = NOTICE_TIME.format(Instant.ofEpochMilli(event.occurredAtMillis()));
        String app = escapeHtml(event.appName() == null ? "An AI app" : event.appName());
        // Every named app's kind is its own; anything else is an app on the person's computer.
        boolean local = AiClientRegistry.Kind.fromWire(event.appKind()) == AiClientRegistry.Kind.LOCAL;
        String heading = local
                ? "An app on your computer was connected to your Huddle login"
                : app + " was connected to your Huddle login";

        String household = event.householdName() == null || event.householdName().isBlank()
                ? "" : " in " + escapeHtml(event.householdName());
        String body = app + " can now read the training of " + joinNames(event.people()) + household + "."
                + " It was connected on " + when + ". It can read workouts, records and routines, and it"
                + " can't change anything.<br><br>"
                + "To stop it, sign in and go to <b>App Settings &rarr; Connected AI apps</b>.<br><br>"
                + "If this wasn't you, reset your password right away with <b>Forgot password?</b> on the"
                + " Huddle sign-in screen. That signs out every device and disconnects every AI app"
                + " connected from your login.";

        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", heading)
                .replace("{{BODY}}", body)
                .replace("{{CTA_URL}}", appUrl)
                .replace("{{CTA_LABEL}}", "Open Huddle");

        String plain = unescapeHtml(body.replace("<br><br>", "\n\n").replace("<b>", "").replace("</b>", "")
                .replace("&rarr;", "→")) + "\n\n" + appUrl;
        return send(event.email(), unescapeHtml(heading), plain, html);
    }

    // "Nate", "Nate and Leo", "Nate, Leo and Sam": each name escaped, since every one was typed by
    // somebody in the household.
    private static String joinNames(List<String> names) {
        if (names == null || names.isEmpty()) {
            return "the people you chose";
        }
        List<String> escaped = names.stream().map(EmailService::escapeHtml).toList();
        if (escaped.size() == 1) {
            return escaped.get(0);
        }
        return String.join(", ", escaped.subList(0, escaped.size() - 1)) + " and " + escaped.get(escaped.size() - 1);
    }

    // Back to plain text for the subject line and the text part. The inverse of escapeHtml, in the
    // reverse order so "&amp;lt;" comes back as "&lt;" rather than "<".
    private static String unescapeHtml(String value) {
        return value.replace("&#39;", "'").replace("&quot;", "\"").replace("&gt;", ">")
                .replace("&lt;", "<").replace("&amp;", "&");
    }

    /**
     * The link an invite email points at.
     *
     * <p>Built here because {@code appOrigin} lives here — the one place that knows which origin
     * the app is served from in this environment. A caller assembling it would need that config
     * threaded to it, and would drift the moment a second caller appeared.
     *
     * <p>Carries the invite id AND the token: the id is the lookup (a BCrypt hash cannot be
     * searched for), and the token is the proof. URL-encoded because the token is Base64URL and
     * the id is a number, but the encoding is not optional — it is what stops a future token
     * alphabet change silently breaking every link.
     *
     * <p>⚠️ Built on {@code appOrigin}, never bare {@code appUrl} — see that field's comment. Using
     * {@code appUrl} here once produced {@code .../app/log/join?...}, a path no client-side route
     * matches, which silently landed every invite link on the login screen with no error at all.
     */
    /**
     * Where an invitation to follow a family routine opens (phase 6): the player, following that
     * group, as that person. A universal link, so it opens the App Store app where it is installed.
     * Carries no sign-in: whoever opens it signs in as themselves, and the server checks they may log
     * for the person.
     */
    public String followUrl(String groupKey, Long personId) {
        return appOrigin + "/app/follow/" + URLEncoder.encode(groupKey, StandardCharsets.UTF_8)
                + "?person=" + URLEncoder.encode(String.valueOf(personId), StandardCharsets.UTF_8);
    }

    /**
     * The invitation to follow a family routine on your own phone, for a login with no phone to push
     * to (phase 6). Only useful while the routine is going, so it says when it started and nothing
     * else: the link's page says when it finished if it is opened later.
     *
     * <p>It goes to the invited person's OWN login, so it speaks to them as "you" and never names
     * them. It said "started Legs for Max and picked you" to Max, which read as two different people
     * (Nate, Dec 16).
     */
    public String sendRoutineInvite(String toEmail, String starterName, String routineName, String followUrl) {
        String who = starterName == null || starterName.isBlank() ? "Someone" : escapeHtml(starterName);
        String routine = escapeHtml(routineName == null ? "a routine" : routineName);
        String heading = who + " started " + routine;
        String body = who + " just started " + routine + " and wants you to do it together."
                + " Follow along on your own phone: you'll see each step and the timer as " + who + " runs it.";
        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", heading)
                .replace("{{BODY}}", body)
                .replace("{{CTA_URL}}", followUrl)
                .replace("{{CTA_LABEL}}", "Follow along");
        String plain = unescapeHtml(body) + "\n\nFollow along: " + followUrl;
        return send(toEmail, unescapeHtml(heading), plain, html);
    }

    /** A trainer's reminder from the roster, for a client whose login has no phone to push to. */
    public String sendTrainerReminder(String toEmail, String trainerName) {
        String who = escapeHtml(trainerName);
        return sendFromTrainer(toEmail, who, who + " sent you a reminder",
                "Ready for a workout? Open Huddle to get started.", "Open Huddle", appOrigin + "/app/log");
    }

    /** A routine a trainer just put on a client's list, for the same client. */
    public String sendRoutineAssigned(String toEmail, String trainerName, String routineName) {
        String who = escapeHtml(trainerName);
        return sendFromTrainer(toEmail, who, "New routine from " + who,
                escapeHtml(routineName) + " is ready on your Routines tab.", "See your routines",
                appOrigin + "/app/routines");
    }

    // Everything passed in is already escaped. The last line says why it arrived: a client on the web
    // gets these by email, and may not think of their trainer as a Huddle account.
    private String sendFromTrainer(String toEmail, String who, String heading, String message, String ctaLabel,
                                   String ctaUrl) {
        String why = "You're getting this because " + who + " trains you on Huddle.";
        String settingsUrl = appOrigin + "/app/settings/reminders";
        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", heading)
                .replace("{{BODY}}", message + "<br><br>" + why
                        + " <a href=\"" + settingsUrl + "\">Turn these off</a>.")
                .replace("{{CTA_URL}}", ctaUrl)
                .replace("{{CTA_LABEL}}", ctaLabel);
        String plain = unescapeHtml(message + "\n\n" + why) + "\n\n" + ctaLabel + ": " + ctaUrl
                + "\n\nTurn these off: " + settingsUrl;
        return send(toEmail, unescapeHtml(heading), plain, html);
    }

    public String joinUrl(Long inviteId, String rawToken) {
        return appOrigin + "/join?i=" + URLEncoder.encode(String.valueOf(inviteId), StandardCharsets.UTF_8)
                + "&t=" + URLEncoder.encode(rawToken, StandardCharsets.UTF_8);
    }

    /**
     * The welcome-to-Plus email, sent at most once per household (see {@code Subscription} and
     * {@code SubscriptionService.applyStripeState}).
     *
     * <p>Copy is deliberately the same line {@code PlusCelebration} shows in-app the instant checkout
     * completes ("Your whole history, every record, and import are unlocked") -- one derivation of
     * what Plus buys, restated in two places rather than invented twice. See {@code planCopy.js}'s
     * {@code PLUS_BENEFITS} if that ever changes.
     */
    /**
     * The welcome email after a first-ever upgrade, written for the tier that was actually bought.
     *
     * <p>⚠️ <b>This took no plan and said "Welcome to Huddle Plus" to everybody.</b> A trainer who
     * had just paid for Pro was congratulated by name on unlocking history, records and import --
     * four things a Pro account already had, and none of the four they had paid for. The tier now
     * arrives on {@link com.worktrac.backend.billing.PlusUpgradedEvent}, because the listener runs
     * after the transaction that knew it has committed.
     *
     * <p>FREE is unreachable here by construction (the event is published only on a first upgrade
     * TO an entitled tier) and throws rather than sending a congratulation about nothing.
     */
    public String sendPlusWelcome(String toEmail, BillingPlan plan) {
        UpgradeCopy copy = upgradeCopy(plan);

        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", escapeHtml(copy.heading()))
                .replace("{{BODY}}", escapeHtml(copy.body())
                        + "<br><br>Thanks for keeping Huddle going.")
                .replace("{{CTA_URL}}", appUrl)
                .replace("{{CTA_LABEL}}", "Open Huddle");

        return send(toEmail, copy.heading(),
                copy.body() + " Thanks for keeping Huddle going. Open Huddle: " + appUrl,
                html);
    }

    private record UpgradeCopy(String heading, String body) {
    }

    /**
     * ⚠️ Exhaustive, with NO default, on purpose -- the same forcing function
     * {@code BillingPlan.features()} and {@code AccountVocab.forPlan()} use. Adding TEAM must not
     * silently mail a sports club a letter about their household's import feature; it should refuse
     * to compile until somebody writes the sentence.
     */
    private UpgradeCopy upgradeCopy(BillingPlan plan) {
        return switch (plan) {
            case FREE -> throw new IllegalArgumentException(
                    "No welcome email for FREE -- this is only ever sent on an upgrade to a paid tier");
            case PLUS -> new UpgradeCopy("Welcome to Huddle Plus",
                    "Your whole history, every record, and import are unlocked. Every workout you've"
                            + " logged, and everything you log from here, stays on screen, all-time"
                            + " records and trends open up over any range, and you can bring in old"
                            + " data from a spreadsheet whenever you're ready.");
            case PRO -> new UpgradeCopy("Welcome to Huddle Pro",
                    "Your practice is open. Every client can have their own login, kept private from"
                            + " the others, and you see all of them. Assign a program with the weights"
                            + " and reps you want hit, keep check-in notes only you can read, and open"
                            + " the roster to see who has stopped showing up.");
        };
    }

    /**
     * A plain billing notice to a household's owner: a heading, a short body, and a button into the
     * app. Used for the In-App Purchase overlap notices (BillingOverlapHandler), whose copy is about
     * a refund or a duplicate subscription rather than a welcome.
     */
    public String sendBillingNotice(String toEmail, String heading, String body) {
        String html = simpleNoticeTemplate
                .replace("{{LOGO_URL}}", logoUrl)
                .replace("{{HEADING}}", escapeHtml(heading))
                .replace("{{BODY}}", escapeHtml(body))
                .replace("{{CTA_URL}}", appUrl)
                .replace("{{CTA_LABEL}}", "Open Huddle");
        return send(toEmail, heading, body + " Open Huddle: " + appUrl, html);
    }

    public String sendPasswordResetSuccess(String toEmail) {
        String html = passwordResetSuccessTemplate.replace("{{LOGO_URL}}", logoUrl);

        return send(toEmail, "Your Huddle password was changed",
                "The password on your Huddle account was just reset. If this wasn't you, reset it again right away.",
                html);
    }

    // Plain-text only (no template) -- this goes to the app's own admins, not end users, in
    // response to a registration event they've opted into via the alert-settings toggle.
    //
    // The plain-text-ness is load-bearing for the contact-form alert, whose body embeds text a
    // household member typed: with no HTML part there is nothing for markup in that text to inject
    // into. Do not give this an HTML template.
    //
    // Returns the ACS messageId, or null when there are no admins configured. Callers that only
    // fire-and-forget (AdminAlertEventListener) ignore it; ContactEmailEventListener stores it on
    // the message row so a send can later be correlated with its Event Grid delivery report.
    public String sendAdminAlert(Collection<String> toEmails, String subject, String body) {
        if (toEmails.isEmpty()) return null;
        return send(toEmails.toArray(new String[0]), subject, body, null);
    }

    // The bare scheme+authority under whatever `appUrl` is configured as -- discards any path (see
    // the `appOrigin` field comment for why that matters beyond just the logo). Email clients need
    // a real, absolute image URL (inline <svg> and data: URIs are both unreliable across
    // Gmail/Outlook), so the logo lives at a fixed path on this origin rather than a separate config
    // property that would need to be kept in sync with app-url per environment.
    private static String originOf(String url) {
        try {
            URI uri = new URI(url);
            return uri.getScheme() + "://" + uri.getAuthority();
        } catch (URISyntaxException e) {
            throw new IllegalStateException("app.email.app-url is not a valid URI: " + url, e);
        }
    }

    private String send(String toEmail, String subject, String plainText, String html) {
        return send(new String[] {toEmail}, subject, plainText, html);
    }

    // Returns the ACS messageId once ACS has accepted the send; throws EmailSendException if ACS's
    // own completed poll result reports anything other than SUCCEEDED. Previously this discarded
    // response.getValue() entirely (poller.waitForCompletion() then nothing read from the
    // result) -- a non-exception ACS failure (bad sender domain, auth issue, etc.) vanished
    // with zero trace anywhere. This is "send accepted" truth only -- whether the message is
    // later actually delivered, bounced, or spam-filtered is a separate, asynchronous truth
    // reported by Event Grid (see emaildelivery.EmailDeliveryWebhookController) and correlated
    // back to this send via the returned messageId.
    //
    // The e2e no-op check runs first: if e2eNoopRecipientPattern is configured (local/lower
    // only -- see EmailProperties) and every recipient matches it, this skips the real ACS call
    // entirely and returns a synthetic messageId instead. Everything above this method --
    // RegistrationEmailEventListener, RegistrationAuditService, the Activity tab -- runs exactly
    // as it would for a real send; only the actual network call to Azure is skipped. Requiring
    // ALL recipients to match (not just one) means a mixed-recipient send (not something this
    // app currently does, but a real guarantee worth keeping) can never be silently half-skipped.
    private String send(String[] toEmails, String subject, String plainText, String html) {
        if (isE2eNoopRecipient(toEmails)) {
            String syntheticMessageId = "noop-" + UUID.randomUUID();
            log.info("Skipping real ACS send to e2e no-op recipient(s) {} (synthetic messageId={})",
                    String.join(",", toEmails), syntheticMessageId);
            return syntheticMessageId;
        }

        EmailMessage message = new EmailMessage()
                .setSenderAddress(senderAddress)
                .setToRecipients(toEmails)
                .setSubject(subject)
                .setBodyPlainText(plainText);
        if (html != null) {
            message.setBodyHtml(html);
        }

        // beginSend POSTs the message and returns only once ACS has ACCEPTED it (202, carrying the
        // operation id that is also the messageId every delivery report quotes). A failure here --
        // network, auth, a refused request -- throws, and the outbox retries: nothing was accepted,
        // so a retry cannot duplicate anything.
        SyncPoller<EmailSendResult, EmailSendResult> poller = emailClient.beginSend(message);

        // Then wait for ACS to finish processing it. Bounded: the outbox leases a row for
        // app.outbox.claim-duration (5 minutes) while it sends, and an unbounded wait could outlive
        // the lease and let another replica send the email a second time.
        //
        // ⚠️ waitUntil, NOT waitForCompletion. waitForCompletion THROWS when the wait runs out, and
        // the outbox then retried the whole send -- re-POSTing an email ACS had already accepted.
        // On 2026-11-12 ACS stopped confirming within 2 minutes (it delivered hours later), and
        // every email went out up to five times, each one also reported as FAILED to the admin.
        // waitUntil returns the latest status instead, and an accepted email is never resent.
        // docs/incidents/2026-11-12-acs-slow-confirmation-resent-accepted-email.md
        PollResponse<EmailSendResult> response;
        try {
            response = poller.waitUntil(SEND_TIMEOUT, LongRunningOperationStatus.SUCCESSFULLY_COMPLETED);
        } catch (RuntimeException e) {
            // beginSend already returned, so ACS accepted this email: what failed is only ASKING
            // about it (status polls refused or erroring). Same reasoning as below -- resending
            // would duplicate it. No messageId survives this path, so the watchdog cannot match a
            // delivery report to it and alerts once the grace period passes: an honest "could not
            // confirm" rather than either a duplicate or silence.
            log.warn("Polling ACS for an accepted send failed; treating it as unconfirmed", e);
            recordUnconfirmed(toEmails, null, LongRunningOperationStatus.IN_PROGRESS);
            return null;
        }
        EmailSendResult result = response.getValue();

        if (!response.getStatus().isComplete()) {
            // Accepted but not yet confirmed. Not a failure, and must not be retried. The rare
            // case this gives up -- ACS failing it LATER -- is still caught: the delivery report
            // Event Grid sends for every terminal outcome arrives on EmailDeliveryWebhookController,
            // and should none arrive at all, RegistrationDispatchWatchdog finds this row and alerts.
            String messageId = result != null ? result.getId() : null;
            recordUnconfirmed(toEmails, messageId, response.getStatus());
            return messageId;
        }

        // Confirmed within the wait: exactly the behavior this always had. Anything but SUCCEEDED
        // is the "non-exception ACS failure" (bad sender domain, auth issue, all recipients
        // suppressed...) that used to vanish with zero trace -- it throws, so it is retried and,
        // after the last attempt, recorded as FAILED and alerted.
        if (result == null || result.getStatus() != EmailSendStatus.SUCCEEDED) {
            throw new EmailSendException(result != null
                    ? describeFailure(result)
                    : "ACS send completed with status " + response.getStatus() + " and no result");
        }
        return result.getId();
    }

    // Isolated like RegistrationEmailEventListener.recordSafely: failing to write this row must
    // never turn an accepted send into an exception, because an exception makes the outbox resend.
    private void recordUnconfirmed(String[] toEmails, String messageId, LongRunningOperationStatus status) {
        String detail = "ACS accepted the send but had not confirmed it after " + SEND_TIMEOUT.toMinutes()
                + " minutes (status " + status + "). Not resent; its delivery report will follow.";
        for (String to : toEmails) {
            log.warn("Email to {} accepted by ACS but unconfirmed after {} (messageId={}); not resending",
                    to, SEND_TIMEOUT, messageId);
            try {
                auditService.record(to, RegistrationEventType.EMAIL_SEND_UNCONFIRMED, detail, null, messageId);
            } catch (RuntimeException e) {
                log.error("Failed to record EMAIL_SEND_UNCONFIRMED for {} (messageId={})", to, messageId, e);
            }
        }
    }

    private boolean isE2eNoopRecipient(String[] toEmails) {
        if (e2eNoopRecipientPattern == null) {
            return false;
        }
        return Arrays.stream(toEmails)
                .allMatch(email -> e2eNoopRecipientPattern.matcher(email.toLowerCase(Locale.ROOT)).matches());
    }

    private String describeFailure(EmailSendResult result) {
        ResponseError error = result.getError();
        String code = error != null ? error.getCode() : "unknown";
        String errorMessage = error != null ? error.getMessage() : "no error details returned by ACS";
        return "ACS send did not succeed: status=" + result.getStatus() + " code=" + code
                + " message=" + errorMessage;
    }

    private String plainTextVerificationCode(String code) {
        return "Your verification code is " + code + ". It expires in " + codeExpirationMinutes + " minutes.";
    }

    private String plainTextPasswordResetCode(String code) {
        return "Your password reset code is " + code + ". It expires in " + codeExpirationMinutes + " minutes.";
    }

    private String loadTemplate(String classpathLocation) {
        try {
            return new String(new ClassPathResource(classpathLocation).getInputStream().readAllBytes(),
                    StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException("Failed to load email template: " + classpathLocation, e);
        }
    }
}
