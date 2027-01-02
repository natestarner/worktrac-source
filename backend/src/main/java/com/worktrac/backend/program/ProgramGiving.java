package com.worktrac.backend.program;

import com.worktrac.backend.cover.Covers;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonService;
import com.worktrac.backend.reminder.ClientReminderService;
import com.worktrac.backend.routine.ProgramRoutines;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Starting a program for somebody who can't see it: a trainer's client, who sees nobody else here (Nate, 2027-01-01).
 *
 * <p>They get a program of their own made from it, as somebody adding it from a link would, and that one is started.
 * So no client is ever in a program with another, and who sees what stays as it was. Where people see each other it
 * is the one program for all of them ({@link ProgramService#start}).
 */
@Service
public class ProgramGiving {

    private final ProgramService programService;
    private final ProgramShareService shareService;
    private final ProgramRepository programRepository;
    private final ProgramPersonRepository programPersonRepository;
    private final ProgramRoutines programRoutines;
    private final PersonService personService;
    private final ClientReminderService clientReminders;
    private final Covers covers;
    private final Clock clock;

    public ProgramGiving(ProgramService programService, ProgramShareService shareService, ProgramRepository programRepository,
                         ProgramPersonRepository programPersonRepository, ProgramRoutines programRoutines,
                         PersonService personService, ClientReminderService clientReminders, Covers covers, Clock clock) {
        this.programService = programService;
        this.shareService = shareService;
        this.programRepository = programRepository;
        this.programPersonRepository = programPersonRepository;
        this.programRoutines = programRoutines;
        this.personService = personService;
        this.clientReminders = clientReminders;
        this.covers = covers;
        this.clock = clock;
    }

    @Transactional
    public ProgramDto start(AccountAccess access, Long personId, Long programId, StartProgramRequest request) {
        // Where people can't see each other, whoever may read the page it is on may give it: an assistant, from the
        // trainer's own page, which stays as it is (Nate, 2027-01-01). Everybody it is started for is theirs to write
        // for, or it is refused.
        boolean together = access.membersSeeEveryone();
        Person person = together
                ? personService.requireWritablePerson(personId, access) : personService.requireVisiblePerson(personId, access);
        Program program = programService.requireVisible(access, person, programId);
        Set<Long> starting = request.personIds() == null || request.personIds().isEmpty()
                ? Set.of(person.getId()) : new LinkedHashSet<>(request.personIds());
        if (together) {
            programService.start(access, personId, programId, request);
        } else {
            for (Long id : starting) {
                startApart(access, program, personService.requireWritablePerson(id, access), request);
            }
        }
        if (Boolean.TRUE.equals(request.letThemKnow())) {
            for (Long id : starting) {
                clientReminders.programAssigned(access, personService.requireWritablePerson(id, access), program.getName());
            }
        }
        return programService.single(access, person, program);
    }

    private void startApart(AccountAccess access, Program program, Person person, StartProgramRequest request) {
        if (programRepository.findVisibleTo(program.getId(), person.getId(), access.accountId(), false).isPresent()) {
            programService.start(access, person.getId(), program.getId(), request.onlyFor(person.getId()));
            return;
        }
        Program theirs = programRepository.findCopiesSeenBy(person.getId(), access.accountId(), false, program.getId()).stream()
                .filter(copy -> copy.getSourceVersion() != null && copy.getSourceVersion() >= program.getVersion())
                .findFirst().orElseGet(() -> copyFor(access, program, person));
        // Given to them again while they are doing it: their place stays.
        boolean doingIt = programPersonRepository.findByProgramIdAndPersonId(theirs.getId(), person.getId())
                .filter(ProgramPerson::isActive).isPresent();
        if (!doingIt) {
            programService.start(access, person.getId(), theirs.getId(), request.onlyFor(person.getId()));
        }
    }

    private Program copyFor(AccountAccess access, Program program, Person person) {
        programRoutines.readyPlans(program.getWorkouts().stream().map(ProgramWorkout::getRoutine).distinct().toList());
        // Whoever gives it, never whose list it is on: that can be another client.
        // Nobody, where they give it to themselves.
        String from = access.isSelf(person.getId()) ? null : clientReminders.trainerName(access);
        ProgramRoutines.Copier copier = programRoutines.copier(access, from);
        Program made = shareService.copy(access, program, person, from,
                (copy, routine) -> copier.give(copy.getId(), person, routine, clock.instant()));
        covers.copyProgramWithin(program.getId(), made.getId());
        return made;
    }
}
