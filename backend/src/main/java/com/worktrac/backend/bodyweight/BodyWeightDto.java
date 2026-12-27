package com.worktrac.backend.bodyweight;

import java.math.BigDecimal;
import java.time.LocalDate;

public record BodyWeightDto(LocalDate date, BigDecimal weight, String unit) {

    static BodyWeightDto from(BodyWeight entry) {
        return new BodyWeightDto(entry.getWeighedOn(), entry.getWeight(), entry.getUnit());
    }
}
