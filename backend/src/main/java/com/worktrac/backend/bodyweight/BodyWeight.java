package com.worktrac.backend.bodyweight;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/** What a person weighed on one day (V195). Who may read it: {@link BodyWeightService}. */
@Entity
@Table(name = "body_weights")
public class BodyWeight {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "person_id", nullable = false, updatable = false)
    private Long personId;

    @Column(name = "weighed_on", nullable = false, updatable = false)
    private LocalDate weighedOn;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal weight;

    @Column(nullable = false, length = 2)
    private String unit;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected BodyWeight() {
    }

    BodyWeight(Long personId, LocalDate weighedOn, Instant createdAt) {
        this.personId = personId;
        this.weighedOn = weighedOn;
        this.createdAt = createdAt;
    }

    void weigh(BigDecimal weight, String unit) {
        this.weight = weight;
        this.unit = unit;
    }

    LocalDate getWeighedOn() {
        return weighedOn;
    }

    BigDecimal getWeight() {
        return weight;
    }

    String getUnit() {
        return unit;
    }
}
