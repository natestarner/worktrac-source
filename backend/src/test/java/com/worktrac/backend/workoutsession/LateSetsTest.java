package com.worktrac.backend.workoutsession;

import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.support.MutableClock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** A phone that was offline sends its sets and its End when it is back: each belongs where it was DONE. */
class LateSetsTest {

    private final List<WorkoutSession> rows = new ArrayList<>();
    private final MutableClock clock = new MutableClock();
    private final Person person = mock(Person.class);
    private WorkoutSessionService service;
    private Instant gym;

    @BeforeEach
    void setUp() {
        when(person.getId()).thenReturn(1L);
        WorkoutSessionRepository repo = mock(WorkoutSessionRepository.class);
        when(repo.findFirstByPerson_IdAndEndedAtIsNull(anyLong()))
                .thenAnswer(i -> rows.stream().filter(s -> s.getEndedAt() == null).findFirst());
        when(repo.findFirstByPerson_IdAndStartedAtLessThanEqualOrderByStartedAtDesc(anyLong(), any()))
                .thenAnswer(i -> rows.stream().filter(s -> !s.getStartedAt().isAfter(i.getArgument(1)))
                        .max(Comparator.comparing(WorkoutSession::getStartedAt)));
        when(repo.save(any())).thenAnswer(i -> {
            rows.add(i.getArgument(0));
            return i.getArgument(0);
        });
        PersonService people = mock(PersonService.class);
        when(people.requireWritablePerson(anyLong(), any(AccountAccess.class))).thenReturn(person);
        service = new WorkoutSessionService(repo, null, null, people, null, clock);
        gym = clock.instant();
    }

    private WorkoutSession set(Duration afterStart) {
        return service.getOrCreateLiveSession(person, gym.plus(afterStart), null);
    }

    private void end(Duration afterStart) {
        service.endWorkout(mock(AccountAccess.class), 1L, gym.plus(afterStart));
    }

    private void screenReads() {
        service.getLiveSession(person); // closes a workout that went quiet, as every read does
    }

    @Test
    void setsOfOneWorkoutStayTogetherHoweverLateTheyArrive() {
        for (int hoursLate : new int[] {1, 7, 10, 72}) {
            rows.clear();
            gym = clock.instant();
            clock.advance(Duration.ofHours(hoursLate));
            for (int n = 0; n < 5; n++) {
                set(Duration.ofMinutes(2L * n));
                screenReads();
            }
            assertThat(rows).as("%d hours late", hoursLate).hasSize(1);
            assertThat(rows.get(0).getStartedAt()).isEqualTo(gym);
            assertThat(rows.get(0).getLastActivityAt()).isEqualTo(gym.plus(Duration.ofMinutes(8)));
        }
    }

    @Test
    void twoWorkoutsArrivingTogetherStayTwoAndEachEndsWhenItsEndWasTapped() {
        clock.advance(Duration.ofHours(12));
        set(Duration.ZERO);
        set(Duration.ofMinutes(20));
        screenReads();
        end(Duration.ofMinutes(25));
        set(Duration.ofHours(3));
        end(Duration.ofMinutes(190));
        assertThat(rows).extracting(WorkoutSession::getEndedAt)
                .containsExactly(gym.plus(Duration.ofMinutes(25)), gym.plus(Duration.ofMinutes(190)));
    }

    @Test
    void aWorkoutThatArrivedLateIsNotStillOpenTheNextMorning() {
        clock.advance(Duration.ofHours(7));
        WorkoutSession evening = set(Duration.ZERO);
        clock.advance(Duration.ofHours(6));
        assertThat(set(Duration.ofHours(13))).isNotSameAs(evening);
        assertThat(evening.getEndedAt()).isEqualTo(gym);
    }

    @Test
    void yesterdaysSetAndEndLeaveTodaysWorkoutOnAnotherDeviceAlone() {
        clock.advance(Duration.ofHours(24));
        WorkoutSession today = service.getOrCreateLiveSession(person, clock.instant(), null);
        WorkoutSession yesterday = set(Duration.ZERO);
        assertThat(set(Duration.ofMinutes(5))).isSameAs(yesterday).isNotSameAs(today);
        end(Duration.ofMinutes(9));
        assertThat(yesterday.getEndedAt()).isEqualTo(gym.plus(Duration.ofMinutes(9)));
        assertThat(today.getEndedAt()).isNull();
    }

    @Test
    void anEndAtTheVeryTimeOfTheLastSetStillEndsTheWorkout() {
        WorkoutSession first = set(Duration.ZERO);
        end(Duration.ZERO);
        assertThat(set(Duration.ofMinutes(1))).isNotSameAs(first);
        assertThat(first.getEndedAt()).isEqualTo(gym);
    }

    @Test
    void anEndSentTwiceLeavesTheNextWorkoutOpen() {
        set(Duration.ZERO);
        clock.advance(Duration.ofMinutes(40));
        end(Duration.ofMinutes(30));
        WorkoutSession next = set(Duration.ofMinutes(35));
        end(Duration.ofMinutes(30)); // its answer was lost, so the phone sends it again
        assertThat(next.getEndedAt()).isNull();
        assertThat(rows.get(0).getEndedAt()).isEqualTo(gym.plus(Duration.ofMinutes(30)));
    }
}
