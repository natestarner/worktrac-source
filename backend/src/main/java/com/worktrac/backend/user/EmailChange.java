package com.worktrac.backend.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

/**
 * One request to change the email a login signs in with (V152, {@link EmailChangeService}).
 *
 * <p>PENDING until the code mailed to {@code newEmail} is entered; CONFIRMED once users.email has
 * changed, when it also carries the "This wasn't me" link mailed to {@code oldEmail}; CANCELLED by a
 * newer request, by Cancel, or by too many wrong codes; SECURED once that link was used.
 */
@Entity
@Table(name = "email_changes")
public class EmailChange {

    public enum Status { PENDING, CONFIRMED, CANCELLED, SECURED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "old_email", nullable = false, length = 255)
    private String oldEmail;

    @Column(name = "new_email", nullable = false, length = 255)
    private String newEmail;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status;

    @Column(name = "code_hash", length = 255)
    private String codeHash;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "code_expires_at")
    private Instant codeExpiresAt;

    @Column(name = "attempt_count", nullable = false)
    private int attemptCount;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "last_sent_at")
    private Instant lastSentAt;

    @Column(name = "resend_count", nullable = false)
    private int resendCount;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "confirmed_at")
    private Instant confirmedAt;

    @Column(name = "secure_token_hash", length = 255)
    private String secureTokenHash;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "secure_expires_at")
    private Instant secureExpiresAt;

    @Column(name = "secure_attempt_count", nullable = false)
    private int secureAttemptCount;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "secured_at")
    private Instant securedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected EmailChange() {
    }

    public EmailChange(Long userId, String oldEmail, String newEmail, String codeHash, Instant codeExpiresAt,
                       Instant now) {
        this.userId = userId;
        this.oldEmail = oldEmail;
        this.newEmail = newEmail;
        this.status = Status.PENDING;
        this.codeHash = codeHash;
        this.codeExpiresAt = codeExpiresAt;
        this.lastSentAt = now;
        this.createdAt = now;
    }

    @PrePersist
    void prePersist() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    /** A newer request, Cancel, or too many wrong codes. The code can never be used again. */
    public void cancel() {
        this.status = Status.CANCELLED;
        this.codeHash = null;
    }

    public void newCode(String codeHash, Instant expiresAt, Instant now) {
        this.codeHash = codeHash;
        this.codeExpiresAt = expiresAt;
        this.attemptCount = 0;
        this.lastSentAt = now;
        this.resendCount++;
    }

    public void recordWrongCode() {
        this.attemptCount++;
    }

    public void confirm(String secureTokenHash, Instant secureExpiresAt, Instant now) {
        this.status = Status.CONFIRMED;
        this.codeHash = null;
        this.confirmedAt = now;
        this.secureTokenHash = secureTokenHash;
        this.secureExpiresAt = secureExpiresAt;
    }

    public void recordWrongSecureToken() {
        this.secureAttemptCount++;
    }

    /** The link can never be used again: this one was used, or another one of the login's was. */
    public void retireSecureLink() {
        this.secureTokenHash = null;
    }

    public void secure(Instant now) {
        this.status = Status.SECURED;
        this.securedAt = now;
        this.secureTokenHash = null;
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public String getOldEmail() {
        return oldEmail;
    }

    public String getNewEmail() {
        return newEmail;
    }

    public Status getStatus() {
        return status;
    }

    public String getCodeHash() {
        return codeHash;
    }

    public Instant getCodeExpiresAt() {
        return codeExpiresAt;
    }

    public int getAttemptCount() {
        return attemptCount;
    }

    public Instant getLastSentAt() {
        return lastSentAt;
    }

    public int getResendCount() {
        return resendCount;
    }

    public Instant getConfirmedAt() {
        return confirmedAt;
    }

    public String getSecureTokenHash() {
        return secureTokenHash;
    }

    public Instant getSecureExpiresAt() {
        return secureExpiresAt;
    }

    public int getSecureAttemptCount() {
        return secureAttemptCount;
    }

    public Instant getSecuredAt() {
        return securedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
