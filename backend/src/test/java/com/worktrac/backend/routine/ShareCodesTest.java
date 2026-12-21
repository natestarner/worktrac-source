package com.worktrac.backend.routine;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashSet;
import java.util.Set;
import org.junit.jupiter.api.Test;

// A shared routine's link code (Duet loop 2): 10 random base62 characters, and anything else is
// answered as an unknown link without a query.
class ShareCodesTest {

    @Test
    void aCodeIsTenBase62Characters() {
        for (int i = 0; i < 200; i++) {
            String code = ShareCodes.next();
            assertThat(code).hasSize(10).matches("[A-Za-z0-9]{10}");
            assertThat(ShareCodes.looksValid(code)).isTrue();
        }
    }

    @Test
    void codesDoNotRepeat() {
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < 5_000; i++) {
            assertThat(seen.add(ShareCodes.next())).isTrue();
        }
    }

    @Test
    void anythingElseIsNotACode() {
        assertThat(ShareCodes.looksValid(null)).isFalse();
        assertThat(ShareCodes.looksValid("")).isFalse();
        assertThat(ShareCodes.looksValid("abc")).isFalse();
        assertThat(ShareCodes.looksValid("abcdefghijk")).isFalse();
        assertThat(ShareCodes.looksValid("abcd-fghij")).isFalse();
        assertThat(ShareCodes.looksValid("abcd%20ghi")).isFalse();
        assertThat(ShareCodes.looksValid("ABCDEFGHIé")).isFalse();
    }
}
