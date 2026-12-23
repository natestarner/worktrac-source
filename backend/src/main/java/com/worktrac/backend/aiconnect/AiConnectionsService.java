package com.worktrac.backend.aiconnect;

import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.MemberPersonName;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.person.PersonRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The "Connected AI apps" section in Settings: what each login sees about AI connections, and
 * Disconnect.
 *
 * <p>Three lists, so nobody is shared behind their back:
 * <ul>
 *   <li><b>yours</b> -- the connections this login made;</li>
 *   <li><b>household</b> -- everyone else's, shown to the OWNER only ({@code MANAGE_HOUSEHOLD}),
 *       including a child's own, with Disconnect;</li>
 *   <li><b>includingYou</b> -- other logins' connections that include this login's own person
 *       ("Your workouts are included in Nate's Claude").</li>
 * </ul>
 */
@Service
public class AiConnectionsService {

    private static final Logger log = LoggerFactory.getLogger(AiConnectionsService.class);

    public record PersonName(Long id, String name) {
    }

    public record ConnectionDto(Long id, String appName, String appKind, String connectedBy, boolean yours,
                                Instant connectedAt, Instant lastUsedAt, List<PersonName> people,
                                int callsToday, int callsThisMonth) {
    }

    public record IncludingYouDto(Long id, String appName, String connectedBy) {
    }

    public record ConnectionsDto(boolean enabled, int dailyLimit, int householdCallsToday,
                                 List<ConnectionDto> yours, List<ConnectionDto> household,
                                 List<IncludingYouDto> includingYou) {
    }

    private final AiConnectStore store;
    private final AiConnectProperties properties;
    private final AiTokenSigner signer;
    private final AiUsageMeter meter;
    private final PersonRepository personRepository;
    private final AccountMembershipRepository membershipRepository;
    private final Clock clock;

    public AiConnectionsService(AiConnectStore store, AiConnectProperties properties, AiTokenSigner signer,
                                AiUsageMeter meter, PersonRepository personRepository,
                                AccountMembershipRepository membershipRepository, Clock clock) {
        this.store = store;
        this.properties = properties;
        this.signer = signer;
        this.meter = meter;
        this.personRepository = personRepository;
        this.membershipRepository = membershipRepository;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public ConnectionsDto list(AccountAccess access) {
        // A connection whose login has left the household is already refused on every call; list only
        // logins still here (AiConnectCleanup marks the rest ended within the hour).
        java.util.Set<Long> members = membershipRepository.findByAccount_Id(access.accountId()).stream()
                .map(m -> m.getUser().getId()).collect(Collectors.toSet());
        List<AiConnectStore.ConnectionRow> all = store.activeConnectionsInAccount(access.accountId()).stream()
                .filter(c -> members.contains(c.userId())).toList();
        List<Long> ids = all.stream().map(AiConnectStore.ConnectionRow::id).toList();
        Map<Long, List<Long>> grants = store.connectionPeople(ids);
        Map<Long, AiConnectStore.UsageTotals> usage = store.usageTotals(ids,
                LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC));
        Map<Long, String> personNames = personRepository.findByAccount_IdOrderByCreatedAtAscIdAsc(access.accountId())
                .stream().collect(Collectors.toMap(Person::getId, Person::getName));
        Map<Long, String> loginNames = MemberPersonName.toMap(membershipRepository.findPersonNamesByUser(access.accountId()));
        boolean seesHousehold = access.has(Permission.MANAGE_HOUSEHOLD);

        List<ConnectionDto> yours = new ArrayList<>();
        List<ConnectionDto> household = new ArrayList<>();
        List<IncludingYouDto> includingYou = new ArrayList<>();
        for (AiConnectStore.ConnectionRow row : all) {
            boolean mine = row.userId() == access.userId();
            List<Long> granted = grants.getOrDefault(row.id(), List.of());
            String appName = AiClientRegistry.Kind.fromWire(row.clientKind()).displayName(row.clientName());
            String by = loginNames.get(row.userId());
            if (mine || seesHousehold) {
                AiConnectStore.UsageTotals totals = usage.getOrDefault(row.id(), new AiConnectStore.UsageTotals(0, 0));
                int pending = meter.pendingCallsToday(row.id());
                ConnectionDto dto = new ConnectionDto(row.id(), appName, row.clientKind(), by, mine, row.createdAt(),
                        row.lastUsedAt(),
                        granted.stream().filter(personNames::containsKey)
                                .map(id -> new PersonName(id, personNames.get(id))).toList(),
                        totals.today() + pending, totals.thisMonth() + pending);
                (mine ? yours : household).add(dto);
            }
            if (!mine && access.selfPersonId() != null && granted.contains(access.selfPersonId())) {
                includingYou.add(new IncludingYouDto(row.id(), appName, by));
            }
        }
        return new ConnectionsDto(signer.ready(), properties.getCallsPerDay(),
                meter.householdCallsToday(access.accountId()), yours, household, includingYou);
    }

    /**
     * Ends a connection: your own, or -- for the owner -- anyone's in the household. Anything else
     * is a 404, so a member cannot learn another login's connection ids exist.
     */
    @Transactional
    public void disconnect(AccountAccess access, long connectionId) {
        AiConnectStore.ConnectionRow row = store.findConnection(connectionId)
                .filter(AiConnectStore.ConnectionRow::active)
                .filter(c -> c.accountId() == access.accountId())
                .filter(c -> c.userId() == access.userId() || access.has(Permission.MANAGE_HOUSEHOLD))
                .orElseThrow(() -> new NotFoundException("That AI connection isn't here any more."));
        store.revokeConnection(row.id(), "disconnected", clock.instant());
        log.info("AI connection {} disconnected by user={} account={}", row.id(), access.userId(), access.accountId());
    }

}
