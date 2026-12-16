package com.worktrac.backend.routinegroup;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface RoutineGroupMemberRepository extends JpaRepository<RoutineGroupMember, Long> {

    List<RoutineGroupMember> findByGroupIdOrderByIdAsc(Long groupId);

    Optional<RoutineGroupMember> findByGroupIdAndPersonId(Long groupId, Long personId);
}
