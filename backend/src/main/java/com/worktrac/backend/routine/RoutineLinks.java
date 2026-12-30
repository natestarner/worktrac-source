package com.worktrac.backend.routine;

import com.worktrac.backend.billing.SubscriptionService;
import com.worktrac.backend.config.EmailProperties;
import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.AccountRole;
import com.worktrac.backend.membership.MembershipStatus;
import com.worktrac.backend.person.Person;
import java.net.URI;
import java.util.Optional;
import org.springframework.stereotype.Component;

/**
 * Whether a routine's link is live, and its address: the ONE rule behind the shared page, Add, Explore
 * and "Pat S. updated this routine" ({@link RoutineUpdateService}), and a program's ({@link ProgramRoutines}). Live means it has a code and whoever
 * shared it can still use Huddle: a login paused because its household lost member logins has its links
 * off until the household is Plus again, and a person whose login has gone has theirs off. So does a household whose
 * sharing Huddle has switched off (V231).
 */
@Component
public class RoutineLinks {

    private final RoutineRepository routineRepository;
    private final AccountMembershipRepository membershipRepository;
    private final SubscriptionService subscriptionService;
    private final EmailProperties emailProperties;
    private final FamilyRoutines familyRoutines;

    public RoutineLinks(RoutineRepository routineRepository, AccountMembershipRepository membershipRepository,
                        SubscriptionService subscriptionService, EmailProperties emailProperties,
                        FamilyRoutines familyRoutines) {
        this.familyRoutines = familyRoutines;
        this.routineRepository = routineRepository;
        this.membershipRepository = membershipRepository;
        this.subscriptionService = subscriptionService;
        this.emailProperties = emailProperties;
    }

    Optional<Routine> findLive(String code) {
        if (!ShareCodes.looksValid(code)) {
            return Optional.empty();
        }
        return routineRepository.findByShareCode(code).filter(routine -> canUseHuddle(familyRoutines.makerOf(routine)));
    }

    boolean isLive(Routine routine) {
        return routine.getShareCode() != null && canUseHuddle(familyRoutines.makerOf(routine));
    }

    // The sharer is the routine's person, or a Family routine's maker (only your own routines can be
    // shared). Their login must still exist and not be paused. An owner never pauses, so the plan is
    // read only for anyone else.
    boolean canUseHuddle(Person person) {
        if (person.getAccount().isSharingOff()) {
            return false;
        }
        Optional<AccountMembership> membership =
                membershipRepository.findByAccount_IdAndPerson_Id(person.getAccount().getId(), person.getId());
        if (membership.isEmpty()) {
            return false;
        }
        AccountRole role = membership.get().getAccountRole();
        return role == AccountRole.OWNER
                || MembershipStatus.forRole(role, subscriptionService.entitledPlan(person.getAccount().getId()))
                        == MembershipStatus.ACTIVE;
    }

    /** The name a shared link carries ("Pat S."). */
    String sharedBy(Routine routine) {
        return SharedByName.of(familyRoutines.makerOf(routine).getName());
    }

    /** This environment's web app (app.huddle.fitness, app.dev..., or local's). */
    String webOrigin() {
        try {
            URI uri = URI.create(emailProperties.getAppUrl());
            return uri.getScheme() + "://" + uri.getRawAuthority();
        } catch (RuntimeException e) {
            return "https://app.huddle.fitness";
        }
    }
}
