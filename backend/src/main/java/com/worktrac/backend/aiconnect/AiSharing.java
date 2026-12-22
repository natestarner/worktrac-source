package com.worktrac.backend.aiconnect;

import com.worktrac.backend.billing.PlanFeature;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.person.PersonService;
import java.util.Collection;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Who a login may share with an AI app. ONE rule, asked at consent and again on every tool call:
 *
 * <p><b>You can share exactly the people you can log for</b> -- the owner anyone, a trusted login
 * anyone but the owner, a member only themselves ({@link PersonService#mayWrite}, the app's own
 * answer, reused rather than restated). On a plan without {@link PlanFeature#AI_HOUSEHOLD_SHARING}
 * (Pro, in v1) that narrows to yourself only.
 *
 * <p>⚠️ Asked again per call, never cached in the connection: demoting a trusted login, or a plan
 * change, must drop people out of an existing connection on its next call.
 */
@Component
public class AiSharing {

    private final PersonRepository personRepository;
    private final PersonService personService;

    public AiSharing(PersonRepository personRepository, PersonService personService) {
        this.personRepository = personRepository;
        this.personService = personService;
    }

    /** Everyone in the household this login could include in a connection, oldest first. */
    @Transactional(readOnly = true)
    public List<Person> shareablePeople(AccountAccess access) {
        return personRepository.findByAccount_IdOrderByCreatedAtAscIdAsc(access.accountId()).stream()
                .filter(person -> mayShare(person, access))
                .toList();
    }

    /** The granted people this login may still share, oldest first. */
    @Transactional(readOnly = true)
    public List<Person> stillShareable(AccountAccess access, Collection<Long> grantedPersonIds) {
        Set<Long> granted = Set.copyOf(grantedPersonIds);
        return shareablePeople(access).stream().filter(person -> granted.contains(person.getId())).toList();
    }

    private boolean mayShare(Person person, AccountAccess access) {
        if (access.isSelf(person.getId())) {
            return true;
        }
        return access.accountPlan().has(PlanFeature.AI_HOUSEHOLD_SHARING) && personService.mayWrite(person, access);
    }
}
