package com.worktrac.backend.routinegroup;

import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.person.PersonService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * Following a family routine on your own phone (phase 6). Full narrative:
 * {@code docs/architecture/follow-along.md}.
 *
 * <h2>The starter's phone owns the run; the server only relays it</h2>
 *
 * The player still runs on the starter's phone exactly as it did (utils/timedPlay.js, wall clock, no
 * network). While a family run is going that phone publishes its run every couple of seconds
 * ({@link #publish}); every phone following it checks in as often ({@link #checkIn}) and draws the
 * player from what it gets back. The run is opaque JSON here: the server keeps the newest version,
 * notes when it went to its review, and answers with the time it holds, so each phone can line its
 * clock up with the starter's. Nothing in the run reaches History through this table; each phone saves
 * its own person's sets from its own review, through the ordinary set writes.
 *
 * <h2>Nothing here may refuse in a way the app has to show</h2>
 *
 * Publishing and checking in run in the background on a timer, and a failed one is simply tried again
 * next time. So a doubt about a detail (a person who can't be invited, a status it doesn't know) is
 * skipped, not refused. Only "this group isn't yours to publish" (403) and "there is no such group"
 * (404) are answers, and the app reads both.
 */
@Service
public class RoutineGroupService {

    static final int KEY_MAX = 64;
    static final int NAME_MAX = 200;
    /** A family run's state: the step snapshot, everyone's targets and the step log. Generous. */
    static final int STATE_MAX = 512 * 1024;
    /** A group whose starter's phone hasn't been heard from in this long is not offered to join (timedPlay.js IDLE_END_MS). */
    static final Duration LIVE_WITHIN = Duration.ofHours(1);
    /** Groups are transient; a household starting another clears its old ones. */
    static final Duration KEEP_FOR = Duration.ofDays(2);
    static final int MAX_INVITES = 20;

    private final RoutineGroupRepository groups;
    private final RoutineGroupMemberRepository members;
    private final PersonService personService;
    private final PersonRepository personRepository;
    private final AccountMembershipRepository memberships;
    private final RoutineInviteDelivery invites;
    private final Clock clock;

    public RoutineGroupService(RoutineGroupRepository groups, RoutineGroupMemberRepository members,
                               PersonService personService, PersonRepository personRepository,
                               AccountMembershipRepository memberships, RoutineInviteDelivery invites, Clock clock) {
        this.groups = groups;
        this.members = members;
        this.personService = personService;
        this.personRepository = personRepository;
        this.memberships = memberships;
        this.invites = invites;
        this.clock = clock;
    }

    public record PublishRequest(Long personId, Long routineId, String routineName, Long version, String status,
                                 String state, List<Long> invite) {
    }

    /**
     * {@code finished} only means anything beside state 'left': it got to the end on its own (V151).
     * {@code have} is the run version the phone already holds: when it is still the newest, the answer
     * leaves {@code state} out (null), since the phone has it. A phone checks in every second while it
     * follows, and the run is the routine's whole step list and log, so that is most of every answer.
     * An older build never sends it and always gets the run.
     */
    public record CheckInRequest(Long personId, Integer seg, String state, Boolean finished, Long have) {
    }

    /**
     * The starter's phone publishes its run. The first publish opens the group (and the login that
     * sent it is its starter from then on); invitations go to each person in {@code invite} who has a
     * login of their own, once per run.
     */
    @Transactional
    public RoutineGroupView publish(AccountAccess access, String key, PublishRequest request) {
        if (request == null) {
            throw new IllegalArgumentException("Nothing to publish");
        }
        String clean = cleanKey(key);
        Person acting = personService.requireWritablePerson(request.personId(), access);
        String state = request.state() == null ? "{}" : request.state();
        if (state.length() > STATE_MAX) {
            throw new IllegalArgumentException("That routine is too large to share");
        }
        Instant now = clock.instant();
        RoutineGroup group = groups.findByAccountIdAndGroupKey(access.accountId(), clean).orElse(null);
        if (group == null) {
            groups.deleteOlderThan(access.accountId(), LocalDateTime.ofInstant(now.minus(KEEP_FOR), ZoneOffset.UTC));
            group = groups.saveAndFlush(new RoutineGroup(access.accountId(), clean, request.routineId(),
                    cleanName(request.routineName()), access.userId(), starterName(access, acting), now));
        } else if (!group.getStarterUserId().equals(access.userId())) {
            // Somebody else's run: following it is a check-in, never a publish.
            throw new ForbiddenException("This routine is being run from another login");
        }
        group.publish(state, request.version() == null ? 0 : request.version(), request.status(), now);
        if (!group.isEnded() && request.invite() != null) {
            invite(access, group, request.invite(), now);
        }
        return view(group, now);
    }

    /**
     * A phone following the group: records where it is and whether it still follows, and answers with
     * the starter's run. An ended group still answers (the phone then goes to its own review).
     */
    @Transactional
    public RoutineGroupView checkIn(AccountAccess access, String key, CheckInRequest request) {
        if (request == null) {
            throw new IllegalArgumentException("Nothing to check in");
        }
        Person person = personService.requireWritablePerson(request.personId(), access);
        RoutineGroup group = requireGroup(access, key);
        Instant now = clock.instant();
        RoutineGroupMember member = members.findByGroupIdAndPersonId(group.getId(), person.getId())
                .orElseGet(() -> members.save(new RoutineGroupMember(group.getId(), person.getId())));
        member.checkIn(access.userId(), request.seg(), request.state(), Boolean.TRUE.equals(request.finished()), now);
        boolean hasIt = request.have() != null && request.have() == group.getStateVersion();
        return view(group, now, !hasIt);
    }

    /** The group as it stands, for a link opened before following it (the "finished at" screen). */
    @Transactional(readOnly = true)
    public RoutineGroupView read(AccountAccess access, String key) {
        return view(requireGroup(access, key), clock.instant());
    }

    /**
     * The household's family runs going now, for the Routines list's Join. Empty where members can't
     * see each other: there are no family routines there.
     */
    @Transactional(readOnly = true)
    public List<LiveRoutineGroup> live(AccountAccess access) {
        if (!access.membersSeeEveryone()) {
            return List.of();
        }
        Instant now = clock.instant();
        List<LiveRoutineGroup> out = new ArrayList<>();
        List<RoutineGroup> live = groups.findLive(access.accountId(), now.minus(LIVE_WITHIN));
        Map<Long, List<Long>> left = live.isEmpty() ? Map.of()
                : members.findByGroupIdInAndFollowState(live.stream().map(RoutineGroup::getId).toList(), RoutineGroupMember.LEFT)
                        .stream().collect(Collectors.groupingBy(RoutineGroupMember::getGroupId,
                                Collectors.mapping(RoutineGroupMember::getPersonId, Collectors.toList())));
        for (RoutineGroup group : live) {
            out.add(new LiveRoutineGroup(group.getGroupKey(), group.getRoutineId(), group.getRoutineName(),
                    group.getStarterName(), group.getStartedAt(), group.getStarterUserId().equals(access.userId()),
                    left.getOrDefault(group.getId(), List.of())));
        }
        return out;
    }

    private void invite(AccountAccess access, RoutineGroup group, List<Long> personIds, Instant now) {
        int sent = 0;
        for (Long personId : personIds.stream().filter(Objects::nonNull).distinct().toList()) {
            if (sent >= MAX_INVITES) {
                return;
            }
            Person person = personRepository.findByIdAndAccount_Id(personId, access.accountId()).orElse(null);
            // Only someone this login could have picked in "Who's doing this?".
            if (person == null || !personService.mayWrite(person, access)) {
                continue;
            }
            AccountMembership login = memberships.findByAccount_IdAndPerson_Id(access.accountId(), personId).orElse(null);
            // No login of their own: they do it on the starter's phone. The starter's own login: nobody to tell.
            if (login == null || login.getUser().getId().equals(access.userId())) {
                continue;
            }
            RoutineGroupMember member = members.findByGroupIdAndPersonId(group.getId(), personId)
                    .orElseGet(() -> members.save(new RoutineGroupMember(group.getId(), personId)));
            if (member.getInvitedAt() != null) {
                continue;
            }
            Long userId = login.getUser().getId();
            String channel = invites.channelFor(userId);
            member.invited(now, channel);
            invites.enqueue(new RoutineInviteEvent(userId, login.getUser().getEmail(), personId, person.getName(),
                    group.getStarterName(), group.getRoutineName(), group.getGroupKey()), channel);
            sent += 1;
        }
    }

    private RoutineGroup requireGroup(AccountAccess access, String key) {
        String clean = cleanKey(key);
        return groups.findByAccountIdAndGroupKey(access.accountId(), clean)
                .orElseThrow(() -> new NotFoundException("That routine isn't running"));
    }

    private RoutineGroupView view(RoutineGroup group, Instant now) {
        return view(group, now, true);
    }

    private RoutineGroupView view(RoutineGroup group, Instant now, boolean withState) {
        List<RoutineGroupView.Member> list = members.findByGroupIdOrderByIdAsc(group.getId()).stream()
                .map(m -> new RoutineGroupView.Member(m.getPersonId(), m.getFollowState(), m.getSeg(),
                        m.getLastSeenAt(), m.getJoinedAt(), m.getLeftAt(), m.getFinishedAt(), m.getInvitedAt(),
                        m.getInviteChannel()))
                .toList();
        return new RoutineGroupView(group.getGroupKey(), group.getRoutineId(), group.getRoutineName(),
                group.getStarterName(), group.getStateVersion(), group.getStatus(), withState ? group.getState() : null, now,
                group.getStartedAt(), group.getStarterSeenAt(), group.getEndedAt(), list);
    }

    private String starterName(AccountAccess access, Person acting) {
        if (access.selfPersonId() != null) {
            return personRepository.findByIdAndAccount_Id(access.selfPersonId(), access.accountId())
                    .map(Person::getName).orElse(acting.getName());
        }
        return acting.getName();
    }

    static String cleanKey(String key) {
        String clean = key == null ? "" : key.trim();
        if (clean.isEmpty() || clean.length() > KEY_MAX || !clean.matches("[A-Za-z0-9_\\-]+")) {
            throw new NotFoundException("That routine isn't running");
        }
        return clean;
    }

    private static String cleanName(String name) {
        String clean = name == null ? "" : name.trim();
        if (clean.isEmpty()) {
            return "Routine";
        }
        return clean.length() > NAME_MAX ? clean.substring(0, NAME_MAX) : clean;
    }
}
