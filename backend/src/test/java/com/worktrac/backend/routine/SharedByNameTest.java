package com.worktrac.backend.routine;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

// "Shared by Pat S.": first word and the last word's initial; nothing else of the person.
class SharedByNameTest {

    @Test
    void firstNameAndLastInitial() {
        assertThat(SharedByName.of("Nate Starner")).isEqualTo("Nate S.");
        assertThat(SharedByName.of("  Mary  Jo   smith ")).isEqualTo("Mary S.");
    }

    @Test
    void aOneWordNameShowsAsTyped() {
        assertThat(SharedByName.of("Pat")).isEqualTo("Pat");
        assertThat(SharedByName.of("Dad")).isEqualTo("Dad");
    }

    @Test
    void noNameIsSomeone() {
        assertThat(SharedByName.of(null)).isEqualTo("Someone");
        assertThat(SharedByName.of("   ")).isEqualTo("Someone");
    }

    // The app draws Huddle's logo beside "From Huddle".
    @Test
    void nobodyElseGoesByHuddle() {
        assertThat(SharedByName.of(" huddle ")).isEqualTo("Someone");
        assertThat(SharedByName.of("Huddle Fan")).isEqualTo("Huddle F.");
    }

    @Test
    void aVeryLongFirstWordIsCut() {
        assertThat(SharedByName.of("x".repeat(300))).hasSize(SharedByName.MAX);
    }
}
