package com.worktrac.backend.person;

import java.math.BigDecimal;

// weightIncrement/durationIncrementSeconds ride /api/auth/me like restTimerEnabled does, which is
// what makes them correct on a cold offline boot: the whole /me payload is written to the client's
// auth snapshot, so the Log screen steps by the right amount with no network.
//
// hasOwnLogin: this person signs in with a login of their own, other than the one reading. Exactly the
// people a family routine started from this login invites to follow on their own phone
// (RoutineGroupService#invite), so "Who's doing this?" can say so, offline too. Only the household list
// (PersonService#list) knows; the single-person answers say false, and nothing reads it from them.
//
// suggestWeights: whether Log offers them a little more once they hit their target, as decided by
// PersonService#suggestsWeights. A client that finds it missing (a snapshot from before V197) shows none.
//
// bodyWeightOn: they are an adult who has body weight turned on (V201), and this login may see it. False to a family
// member who may not, so nothing tells them it exists.
//
// color: a PersonColor key, or null for a person with none saved (the app then goes by their place).
public record PersonDto(Long id, String name, boolean isPrimary, boolean restTimerEnabled,
                        BigDecimal weightIncrement, int durationIncrementSeconds, boolean hasOwnLogin,
                        String color, boolean suggestWeights, boolean bodyWeightOn) {

    /** The account's own person, straight after signing up: never a client, so suggestions start on. */
    public static PersonDto from(Person person) {
        return from(person, false, !Boolean.FALSE.equals(person.getSuggestWeights()), false);
    }

    public static PersonDto from(Person person, boolean hasOwnLogin, boolean suggestWeights, boolean bodyWeightOn) {
        return new PersonDto(person.getId(), person.getName(), person.isPrimary(), person.isRestTimerEnabled(),
                person.getWeightIncrement(), person.getDurationIncrementSeconds(), hasOwnLogin, person.getColor(),
                suggestWeights, bodyWeightOn);
    }
}
