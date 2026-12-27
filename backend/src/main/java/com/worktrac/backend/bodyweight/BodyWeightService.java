package com.worktrac.backend.bodyweight;

import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.person.PersonService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.util.List;

/**
 * Body weight, for adults who turn it on (Nate, 2026-12-26).
 *
 * <p>⚠️ <b>READING it takes the WRITE guard.</b> A family member with a sign-in may see everyone's workouts
 * ({@code requireVisiblePerson}), but nobody's weight except their own: only that person, and whoever may log for
 * them. For the same reason it is not a check-in, and no AI connector tool reads it.
 */
@Service
public class BodyWeightService {

    private final BodyWeightRepository bodyWeightRepository;
    private final BodyWeightConsentRepository consentRepository;
    private final PersonService personService;
    private final Clock clock;

    public BodyWeightService(BodyWeightRepository bodyWeightRepository, BodyWeightConsentRepository consentRepository,
                             PersonService personService, Clock clock) {
        this.bodyWeightRepository = bodyWeightRepository;
        this.consentRepository = consentRepository;
        this.personService = personService;
        this.clock = clock;
    }

    /** Turns it on, by saying this person is an adult, or off, which deletes every weight they have. */
    @Transactional
    public void track(AccountAccess access, Long personId, boolean enabled, boolean adult) {
        personService.requireWritablePerson(personId, access);
        if (!enabled) {
            bodyWeightRepository.deleteByPersonId(personId);
            consentRepository.deleteById(personId);
            return;
        }
        // Never on a member's own word: that sign-in may be a child's.
        if (!access.has(Permission.WRITE_OTHER_PEOPLE)) {
            throw new ForbiddenException("Only the account holder can turn this on.");
        }
        if (!adult) {
            throw new IllegalArgumentException("Body weight is for people who are 18 or older.");
        }
        if (!consentRepository.existsById(personId)) {
            consentRepository.save(new BodyWeightConsent(personId, access.userId(), clock.instant()));
        }
    }

    @Transactional(readOnly = true)
    public List<BodyWeightDto> list(AccountAccess access, Long personId) {
        personService.requireWritablePerson(personId, access);
        return bodyWeightRepository.findByPersonIdOrderByWeighedOnDesc(personId).stream().map(BodyWeightDto::from).toList();
    }

    /**
     * The day's weight, replacing one already there. A weight that waited on a phone while body weight was turned
     * off elsewhere is dropped, not refused: turning it off deletes them all, and a refusal would sit in that
     * phone's queue for good.
     */
    @Transactional
    public void save(AccountAccess access, Long personId, LocalDate date, BodyWeightRequest request) {
        personService.requireWritablePerson(personId, access);
        if (!consentRepository.existsById(personId)) {
            return;
        }
        BodyWeight entry = bodyWeightRepository.findByPersonIdAndWeighedOn(personId, date)
                .orElseGet(() -> new BodyWeight(personId, date, clock.instant()));
        entry.weigh(request.weight(), request.unit());
        bodyWeightRepository.save(entry);
    }

    @Transactional
    public void remove(AccountAccess access, Long personId, LocalDate date) {
        personService.requireWritablePerson(personId, access);
        bodyWeightRepository.findByPersonIdAndWeighedOn(personId, date).ifPresent(bodyWeightRepository::delete);
    }
}
