package com.worktrac.backend.stats;

import com.fasterxml.jackson.databind.JsonNode;
import com.worktrac.backend.exercise.Exercise;
import org.springframework.test.util.ReflectionTestUtils;

// The exercise behind a shared case's set marked "assisted". Only a migration makes one (V189), so there is
// no setter to use.
final class AssistedMachine {

    private AssistedMachine() {
    }

    static Exercise orNull(JsonNode set) {
        if (!set.path("assisted").asBoolean(false)) {
            return null;
        }
        Exercise machine = new Exercise(null, "Assisted Pull-up Machine", null, Exercise.TRACKING_TYPE_STRENGTH, null);
        ReflectionTestUtils.setField(machine, "loadType", Exercise.LOAD_TYPE_ASSISTED);
        return machine;
    }
}
