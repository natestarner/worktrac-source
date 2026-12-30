package com.worktrac.backend.program;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ProgramPersonRepository extends JpaRepository<ProgramPerson, Long> {

    Optional<ProgramPerson> findByProgramIdAndPersonId(Long programId, Long personId);

    /** Everyone who has these programs, for a person's list and who else is doing them. */
    List<ProgramPerson> findByProgramIdInOrderByIdAsc(Collection<Long> programIds);

    /** One program at a time: starting this one stops whatever else they were doing. */
    @Modifying(flushAutomatically = true)
    @Query("UPDATE ProgramPerson p SET p.endedAt = :at "
            + "WHERE p.personId = :personId AND p.programId <> :programId AND p.endedAt IS NULL")
    void stopOthers(@Param("personId") Long personId, @Param("programId") Long programId, @Param("at") Instant at);

    /** Before a person is removed: person_id has no foreign key (V218). What they did goes with the rows. */
    @Modifying
    @Query("DELETE FROM ProgramPerson p WHERE p.personId = :personId")
    void deleteByPersonId(@Param("personId") Long personId);
}
