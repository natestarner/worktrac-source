package com.worktrac.backend.bodyweight;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

/** Body weight is on for this person, and this login said they are an adult (V196). */
@Entity
@Table(name = "body_weight_consents")
public class BodyWeightConsent {

    @Id
    @Column(name = "person_id")
    private Long personId;

    @Column(name = "confirmed_by_user_id")
    private Long confirmedByUserId;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "confirmed_at", nullable = false)
    private Instant confirmedAt;

    protected BodyWeightConsent() {
    }

    BodyWeightConsent(Long personId, Long confirmedByUserId, Instant confirmedAt) {
        this.personId = personId;
        this.confirmedByUserId = confirmedByUserId;
        this.confirmedAt = confirmedAt;
    }
}
