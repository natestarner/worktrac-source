package com.worktrac.backend.user;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface EmailChangeRepository extends JpaRepository<EmailChange, Long> {

    @Query("select c from EmailChange c where c.userId = :userId and c.status = com.worktrac.backend.user.EmailChange.Status.PENDING")
    Optional<EmailChange> findPending(@Param("userId") Long userId);

    // ⚠️ PESSIMISTIC WRITE LOCK, for the attempt-checking paths (a wrong code, a wrong link token):
    // the ceiling is read, compared and incremented in Java, so without the lock parallel guesses all
    // read the same count. Same reasoning as PasswordResetCodeRepository.findByEmailForUpdate.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from EmailChange c where c.userId = :userId and c.status = com.worktrac.backend.user.EmailChange.Status.PENDING")
    Optional<EmailChange> findPendingForUpdate(@Param("userId") Long userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from EmailChange c where c.id = :id")
    Optional<EmailChange> findByIdForUpdate(@Param("id") Long id);

    List<EmailChange> findByUserId(Long userId);
}
