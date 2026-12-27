-- Every Family routine belongs to the account's primary person from now on (FamilyRoutines), whoever
-- made it. It used to belong to whoever was selected when it was made, so removing that person deleted
-- a routine the whole household used. Data only: no table or column changes.
--
-- Nobody should notice. For everyone in the household, this keeps the place each routine has in their
-- list, their own targets (untouched: they hang off the step and the person) and the reps they are
-- shown where they have none. Who made it (created_by_user_id) is untouched too, so whoever could edit
-- it because they made it still can.

-- 1. The reps shown to anyone with no target of their own were read off the routine's person's targets.
--    They live on the step now (routine_exercises.target_reps, unused since V139), for every Family
--    routine. A leftover number from before V139 is cleared where that person has no target.
UPDATE re
SET target_reps = t.target_reps
FROM routine_exercises re
JOIN routines r ON r.id = re.routine_id
LEFT JOIN routine_step_targets t ON t.routine_exercise_id = re.id AND t.person_id = r.person_id
WHERE r.is_family = 1;

-- 2. The routines to move, and the place each has in the primary person's list: the one they gave it,
--    or, if they never placed it, above everything with the newest first, which is where the list was
--    already showing it. Only where household members see each other: elsewhere a Family routine is on
--    its own person's list alone, and moving it would take it away from them.
SELECT r.id AS routine_id,
       r.person_id AS old_person_id,
       r.sort_order AS old_place,
       owner_person.id AS new_person_id,
       COALESCE(placed.sort_order,
                head.sort_order - ROW_NUMBER() OVER (
                    PARTITION BY owner_person.id, CASE WHEN placed.id IS NULL THEN 1 ELSE 0 END
                    ORDER BY r.id)) AS new_place
INTO #family_moves
FROM routines r
JOIN people p ON p.id = r.person_id AND p.is_primary = 0
JOIN accounts a ON a.id = p.account_id AND a.members_see_everyone = 1
CROSS APPLY (SELECT TOP (1) pp.id FROM people pp
             WHERE pp.account_id = p.account_id AND pp.is_primary = 1 ORDER BY pp.id) owner_person
LEFT JOIN routine_list_positions placed
       ON placed.routine_id = r.id AND placed.person_id = owner_person.id
CROSS APPLY (SELECT ISNULL(MIN(places.sort_order), 0) AS sort_order
             FROM (SELECT o.sort_order FROM routines o WHERE o.person_id = owner_person.id
                   UNION ALL
                   SELECT q.sort_order FROM routine_list_positions q WHERE q.person_id = owner_person.id) places) head
WHERE r.is_family = 1;

-- 3. The person it is taken from keeps their place, as everybody else on the list does: in a row.
INSERT INTO routine_list_positions (person_id, routine_id, sort_order)
SELECT m.old_person_id, m.routine_id, m.old_place
FROM #family_moves m
WHERE NOT EXISTS (SELECT 1 FROM routine_list_positions q
                  WHERE q.person_id = m.old_person_id AND q.routine_id = m.routine_id);

-- 4. The routine is the primary person's, and so is its sort_order; their row for it goes.
UPDATE r
SET person_id = m.new_person_id,
    sort_order = m.new_place
FROM routines r
JOIN #family_moves m ON m.routine_id = r.id;

DELETE q
FROM routine_list_positions q
JOIN #family_moves m ON m.routine_id = q.routine_id AND m.new_person_id = q.person_id;

DROP TABLE #family_moves;
