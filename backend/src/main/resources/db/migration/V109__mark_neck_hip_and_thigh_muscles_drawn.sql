-- The body diagram now draws the four muscles it used to list in text only: neck
-- (sternocleidomastoid), hip flexors (iliopsoas), abductors (tensor fasciae latae, gluteus medius)
-- and adductors. The outlines are Huddle's own, beside the library's
-- (frontend/src/components/exercise/bodyOutlines.js). After this only 'full_body' and 'cardio' --
-- labels for conditioning work, not muscles -- are not drawn.
--
-- Keeps the table equal to shared/muscles/muscles.json (LibraryExerciseMusclesTest).
UPDATE muscles
SET drawn = 1
WHERE code IN (N'neck', N'hip_flexors', N'abductors', N'adductors')
  AND drawn = 0;
