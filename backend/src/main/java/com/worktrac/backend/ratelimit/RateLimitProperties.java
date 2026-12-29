package com.worktrac.backend.ratelimit;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties(prefix = "app.rate-limit")
public class RateLimitProperties {

    // Shared by /register and /resend-code -- both cost a real ACS send per hit,
    // so one bucket per source IP covers the abuse case for either endpoint.
    private int perIpPerHour = 10;

    // The HARD global cap on user-facing emails queued per hour, across every replica
    // (GlobalEmailCap counts them from the outbox). Above it, /register, /resend-code,
    // /forgot-password and /resend-reset-code answer 429. Set it just below the hourly quota Azure
    // has granted this sender. It was 30/hour per JVM, which a burst of real sign-ups would hit.
    private int globalEmailSendsPerHour = 1000;

    // The WARNING threshold: refuses nothing, alerts the admin (EMAIL_VOLUME_HIGH) at most once an
    // hour, so a spike reaches a person well before the hard cap refuses anyone.
    private int globalEmailWarningPerHour = 150;

    public int getPerIpPerHour() {
        return perIpPerHour;
    }

    public void setPerIpPerHour(int perIpPerHour) {
        this.perIpPerHour = perIpPerHour;
    }

    public int getGlobalEmailSendsPerHour() {
        return globalEmailSendsPerHour;
    }

    public void setGlobalEmailSendsPerHour(int globalEmailSendsPerHour) {
        this.globalEmailSendsPerHour = globalEmailSendsPerHour;
    }

    public int getGlobalEmailWarningPerHour() {
        return globalEmailWarningPerHour;
    }

    public void setGlobalEmailWarningPerHour(int globalEmailWarningPerHour) {
        this.globalEmailWarningPerHour = globalEmailWarningPerHour;
    }

    // Login limits (LoginRateLimiter). /api/auth/login had no throttle of any kind before this.
    //
    // ⚠️ THE NARROWEST BUCKET, and the one that actually bounds guessing at a single account.
    //
    // 20/hour against ONE ADDRESS. A household re-authenticating never comes close: even a whole
    // family on several devices is a handful of logins a day, and they are spread across different
    // addresses now that each member has their own.
    //
    // ⚠️ <b>IT MUST STAY ABOVE AuthService.MAX_FAILED_LOGINS (10), and that is a correctness
    // constraint rather than a tuning preference.</b> The account lockout and this bucket are
    // triggered by the same attempts, but only the lockout is cleared by a password reset
    // (PasswordResetService.confirmReset -> clearLoginLockout). Set equal to the lockout ceiling,
    // hitting the lockout necessarily empties this bucket too -- so somebody who forgot their
    // password, tripped the lockout, and reset it as instructed would then be refused by the rate
    // limiter for the rest of the hour, and the lockout message
    //
    //     "Too many failed attempts. Try again in a few minutes, or reset your password to get
    //      back in right away."
    //
    // would be a lie at the exact moment it is read. Twenty leaves the lockout as the thing a real
    // account hits first, with headroom to sign in immediately afterwards. Pinned by
    // LoginPerEmailRateLimitTest#aPasswordResetLetsSomebodyStraightBackIn.
    //
    // The bucket still does its own job: for an address with NO account there is no lockout at all,
    // so this is the only per-address bound that exists there -- which is exactly the case the
    // enumeration rule below is about.
    //
    // It is what makes the per-IP bound safe to RAISE. Before member logins, per-IP at 60 was
    // doing two jobs -- bounding guessing and bounding load -- and doing the first badly, since an
    // attacker on 60 IPs got 3600 attempts at one account. Splitting them lets each be sized for
    // its own job.
    //
    // ⚠️ <b>IT MUST BE CONSUMED FOR EVERY SUBMITTED ADDRESS, whether or not an account exists.</b>
    // Consuming only for known emails makes "which addresses eventually 429" a user-enumeration
    // oracle -- exactly what DUMMY_HASH and PasswordResetService's non-enumerating design exist to
    // close, reintroduced through the rate limiter instead of the response. See
    // AuthService.checkLoginAllowed, where it is consumed BEFORE the user lookup for that reason.
    private int loginPerEmailPerHour = 20;

    // Now a pure DoS/CPU bound rather than an anti-guessing one -- that job moved to the per-email
    // bucket above, which does it far better. Raised 60 -> 300 because the old value was shaped by
    // the job it no longer has, and 60/hour is genuinely reachable by legitimate traffic once a
    // household has several member logins behind one home NAT, or a gym's shared wifi. Locking a
    // real family out mid-workout is a worse outcome than a looser bound on a request that costs
    // ~100ms of BCrypt.
    private int loginPerIpPerHour = 300;

    // Backstop against a distributed attempt that rotates source IPs. Sized well above any
    // plausible real total, so it engages only under genuine attack rather than shaping normal use.
    private int loginGlobalPerHour = 2000;

    public int getLoginPerEmailPerHour() {
        return loginPerEmailPerHour;
    }

    public void setLoginPerEmailPerHour(int loginPerEmailPerHour) {
        this.loginPerEmailPerHour = loginPerEmailPerHour;
    }

    public int getLoginPerIpPerHour() {
        return loginPerIpPerHour;
    }

    public void setLoginPerIpPerHour(int loginPerIpPerHour) {
        this.loginPerIpPerHour = loginPerIpPerHour;
    }

    public int getLoginGlobalPerHour() {
        return loginGlobalPerHour;
    }

    public void setLoginGlobalPerHour(int loginGlobalPerHour) {
        this.loginGlobalPerHour = loginGlobalPerHour;
    }

    // Contact-form limits (ContactRateLimiter). Separate buckets from the registration ones above
    // so a burst of contact messages can't lock anyone out of registering, and vice versa.
    //
    // Sized far tighter than the registration limits because the endpoint is authenticated: 5/hour
    // is generous for a real person reporting a bug and implausible for anything else. A household
    // member who legitimately hits it can still write again an hour later, and nothing they typed
    // is lost -- the draft survives the 429.
    private int contactPerUserPerHour = 5;

    private int contactPerIpPerHour = 10;

    // Bounds total admin-alert email spend, the same job globalEmailSendsPerHour does for
    // verification sends. Higher than the per-user cap so a genuinely busy day never silently
    // swallows the third person's report.
    private int contactGlobalPerHour = 20;

    public int getContactPerUserPerHour() {
        return contactPerUserPerHour;
    }

    public void setContactPerUserPerHour(int contactPerUserPerHour) {
        this.contactPerUserPerHour = contactPerUserPerHour;
    }

    public int getContactPerIpPerHour() {
        return contactPerIpPerHour;
    }

    public void setContactPerIpPerHour(int contactPerIpPerHour) {
        this.contactPerIpPerHour = contactPerIpPerHour;
    }

    public int getContactGlobalPerHour() {
        return contactGlobalPerHour;
    }

    public void setContactGlobalPerHour(int contactGlobalPerHour) {
        this.contactGlobalPerHour = contactGlobalPerHour;
    }

    // Changing a login's email (EmailChangeLimiter). Each request mails a code to an address the
    // caller typed, so it is a way to make Huddle send mail -- but only after the current password
    // or a fresh Apple / Google confirmation, and per login. 5/hour is several typos' worth; a
    // resend is limited separately, on the request's own row, like a password reset's.
    private int emailChangePerUserPerHour = 5;

    public int getEmailChangePerUserPerHour() {
        return emailChangePerUserPerHour;
    }

    public void setEmailChangePerUserPerHour(int emailChangePerUserPerHour) {
        this.emailChangePerUserPerHour = emailChangePerUserPerHour;
    }

    // Password-reset codes per submitted address (PasswordResetRateLimiter), whether or not it has an
    // account. Every code allows PasswordResetService.MAX_ATTEMPTS tries, so these two also bound the
    // tries an address can see in a day. 5 an hour covers a code that is slow to arrive and a few
    // resends; 10 a day is well past anyone resetting a password.
    private int passwordResetPerEmailPerHour = 5;

    private int passwordResetPerEmailPerDay = 10;

    public int getPasswordResetPerEmailPerHour() {
        return passwordResetPerEmailPerHour;
    }

    public void setPasswordResetPerEmailPerHour(int passwordResetPerEmailPerHour) {
        this.passwordResetPerEmailPerHour = passwordResetPerEmailPerHour;
    }

    public int getPasswordResetPerEmailPerDay() {
        return passwordResetPerEmailPerDay;
    }

    public void setPasswordResetPerEmailPerDay(int passwordResetPerEmailPerDay) {
        this.passwordResetPerEmailPerDay = passwordResetPerEmailPerDay;
    }

    // Opens of a shared routine's public page per IP per 10 minutes (SharedRoutineRateLimiter). 60 in
    // every deployed environment; the local profile raises it, because every phone on a home network
    // and every local test shares one address there (Duet loop 2, round 1: the busy message came up
    // during testing).
    private int sharedRoutineViewsPerIpPer10Min = 60;

    public int getSharedRoutineViewsPerIpPer10Min() {
        return sharedRoutineViewsPerIpPer10Min;
    }

    public void setSharedRoutineViewsPerIpPer10Min(int sharedRoutineViewsPerIpPer10Min) {
        this.sharedRoutineViewsPerIpPer10Min = sharedRoutineViewsPerIpPer10Min;
    }
}
