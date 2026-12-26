package com.worktrac.backend.workoutset;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;

// A distance that can't be stored is dropped, never thrown on: the set it came with is a durable write.
class SetDistanceTest {

    @ParameterizedTest
    @CsvSource({"4.1,mi,4.10", "6.598,km,6.60", "2000,m,2000.00", "999.99,mi,999.99", "999999,m,999999.00"})
    void keepsADistanceToTwoDecimals(String value, String unit, String stored) {
        SetDistance distance = SetDistance.of(new BigDecimal(value), unit);
        assertThat(distance.value()).isEqualTo(new BigDecimal(stored));
        assertThat(distance.unit()).isEqualTo(unit);
    }

    @ParameterizedTest
    @CsvSource({"0,mi", "-1,km", "0.004,mi", "1000,mi", "1000000,m", "1e999999999,m", "5,yd", "5,MI"})
    void dropsWhatItCannotStore(String value, String unit) {
        assertThat(SetDistance.of(new BigDecimal(value), unit)).isNull();
    }

    @Test
    void needsBothHalves() {
        assertThat(SetDistance.of(null, "mi")).isNull();
        assertThat(SetDistance.of(BigDecimal.ONE, null)).isNull();
    }
}
