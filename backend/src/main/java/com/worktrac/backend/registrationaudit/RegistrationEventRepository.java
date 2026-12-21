package com.worktrac.backend.registrationaudit;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface RegistrationEventRepository extends JpaRepository<RegistrationEvent, Long> {

    // Bounded, not an unbounded findAll() -- the admin Activity feed shows recent history, not
    // the entire lifetime of the table.
    List<RegistrationEvent> findTop500ByOrderByCreatedAtDesc();

    // Backs the Pending tab's per-row "last known email status" -- the most recent send or
    // delivery outcome recorded for that email, regardless of which of the two levels it came
    // from.
    Optional<RegistrationEvent> findFirstByEmailAndEventTypeInOrderByCreatedAtDesc(
            String email, Collection<RegistrationEventType> eventTypes);

    // RegistrationDispatchWatchdog's candidate query: every REGISTER_STARTED in a bounded recent
    // window, to check each for a missing email-dispatch outcome.
    List<RegistrationEvent> findByEventTypeAndCreatedAtBetween(RegistrationEventType eventType, Instant from,
                                                                Instant to);

    // RegistrationDispatchWatchdog's resolution check: has this email had any of the given
    // outcome types recorded at or after its REGISTER_STARTED row's own timestamp?
    // GlobalEmailCap's once-an-hour check for EMAIL_VOLUME_HIGH, shared by every replica.
    boolean existsByEventTypeAndCreatedAtGreaterThanEqual(RegistrationEventType eventType, Instant since);

    // RegistrationDispatchWatchdog's delivery-report check: has ANY delivery report (or the given
    // types) been recorded for this ACS messageId? message_id is indexed (V44).
    boolean existsByMessageIdAndEventTypeIn(String messageId, Collection<RegistrationEventType> eventTypes);

    boolean existsByEmailAndEventTypeInAndCreatedAtGreaterThanEqual(String email,
                                                                     Collection<RegistrationEventType> eventTypes,
                                                                     Instant since);

    // Forget who a login was (Duet loop 3, P4): when a household is deleted, or a removed login is
    // deleted (P3), its rows keep their event type and time -- so admin Activity's counts stay right --
    // and lose the address, the IP, and any detail that quotes the address (a bounce diagnostic often
    // does). email is NOT NULL (V44), so it becomes blank rather than null. Case-insensitive like
    // every email comparison here (the column's collation).
    @Modifying
    @Query(value = "UPDATE registration_events SET email = '', ip_address = NULL, "
            + "detail = CASE WHEN detail IS NOT NULL AND CHARINDEX(email, detail) > 0 THEN NULL ELSE detail END "
            + "WHERE email = :email", nativeQuery = true)
    int forgetEmail(@Param("email") String email);
}
