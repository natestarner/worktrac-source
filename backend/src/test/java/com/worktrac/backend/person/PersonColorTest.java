package com.worktrac.backend.person;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

// Which color a new person starts on, and which keys are colors at all. The frontend's copy of the
// list is held to this one by personColors.test.js.
class PersonColorTest {

    private static Person colored(String color) {
        Person person = new Person(null, "Zorp", false);
        if (color != null) {
            person.setColor(PersonColor.fromKey(color));
        }
        return person;
    }

    @Test
    void aKeyIsLowerCaseAndNothingElseIsAColor() {
        assertThat(PersonColor.fromKey("plum")).isEqualTo(PersonColor.PLUM);
        for (String junk : new String[] {"PLUM", "#84477c", "", "chartreuse"}) {
            assertThatThrownBy(() -> PersonColor.fromKey(junk)).isInstanceOf(IllegalArgumentException.class);
        }
    }

    @Test
    void signingUpNeverFailsOverAColor() {
        assertThat(PersonColor.orFirst("teal")).isEqualTo(PersonColor.TEAL);
        for (String junk : new String[] {null, "", "TEAL", "chartreuse"}) {
            assertThat(PersonColor.orFirst(junk)).isEqualTo(PersonColor.TERRACOTTA);
        }
    }

    @Test
    void aNewPersonGetsTheFirstColorNobodyShows() {
        assertThat(PersonColor.nextFor(List.of())).isEqualTo(PersonColor.TERRACOTTA);
        assertThat(PersonColor.nextFor(List.of(colored("blue"), colored("violet")))).isEqualTo(PersonColor.TERRACOTTA);
        // None saved: they show the color of their place, so that one is taken.
        assertThat(PersonColor.nextFor(List.of(colored(null)))).isEqualTo(PersonColor.BLUE);
    }

    @Test
    void onceAll18AreTakenItIsTheLeastUsed() {
        List<Person> household = new ArrayList<>(Arrays.stream(PersonColor.values()).map(c -> colored(c.key())).toList());
        assertThat(PersonColor.nextFor(household)).isEqualTo(PersonColor.TERRACOTTA);
        household.add(colored("terracotta"));
        assertThat(PersonColor.nextFor(household)).isEqualTo(PersonColor.BLUE);
    }
}
