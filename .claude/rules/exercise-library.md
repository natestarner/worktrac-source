---
paths:
  - "backend/src/main/java/com/worktrac/backend/exercise/**"
  - "frontend/src/utils/muscles*"
  - "frontend/src/utils/muscleSets*"
  - "frontend/src/utils/exerciseSearch*"
  - "frontend/src/utils/exerciseImage*"
  - "frontend/src/utils/exerciseIcons*"
  - "frontend/src/utils/exerciseMatch*"
  - "frontend/src/components/shared/ExerciseIconArt*"
  - "frontend/src/components/exercise/*Picture*"
  - "shared/exercise-pictures/**"
  - "frontend/src/utils/exerciseVideo*"
  - "frontend/src/components/exercise/*Video*"
  - "frontend/public/exercise-images/**"
  - "shared/muscles/**"
  - "shared/exercise-search/**"
  - "docs/exercise-videos/**"
---

# The exercise library: muscles, videos, aliases, pictures

Full story and tests: `docs/architecture/data-model-reference.md` (same headings) and
`docs/architecture/data-model.md`.

**An exercise that is in a routine can't be deleted** (409, naming the routines; Nate, 2027-01-01).

**Adding library exercises** takes, in one change: a migration for the rows; one for their muscles
(raise `LibraryExerciseMusclesTest`'s count); one for aliases; a video CSV; one for images, each file
in `frontend/public/exercise-images/` (raise `LibraryExerciseImagesTest`'s count),
then `python scripts/watch-exercise-images.py` for the Watch's copies. Every name-matched
seed THROWS on a name that matches nothing. Load types are seeded the same way
(`ExerciseLoadTypeTest`).

All of these resolve **once per list call**, never per row, and go on `ExerciseDto`.

## Muscles

- The vocabulary changes in three places at once: a new migration, `shared/muscles/muscles.json`,
  `frontend/src/utils/muscles.js`. Never edit V91.
- **Never require muscles on a create**, or refuse an unknown code: it is a durable write, and a 400
  loses it. `ExerciseMuscleWriter` normalizes.
- Written only on the insert branch, by a create or an import. An existing exercise keeps its own.
- `counts_toward_muscles` is a separate question, set by migration only: 0 for stretches and cardio,
  which keep their muscles but count as conditioning. Absent reads as true.
- `PUT /{id}/muscles`: `mayEditSharedResource` is what refuses (`MemberPermissionsTest`).

## Videos

- A library exercise's comes by migration generated from `docs/exercise-videos/` with `scripts/video-migration.mjs`.
  Never hand-write one, and no API changes one.
- **A household's own exercise takes a pasted YouTube link** (`OwnExerciseVideos`): only
  `EDIT_ANY_SHARED_RESOURCE`, so NOT a member who added it. Whose it is and its shape come from YouTube, never the client.
- **Never send a household's video to the AI connector** (`HuddleMcpTools.exerciseInfo`).
- A video is seen only when it is active AND not in `turned_off_videos`, wherever it is read from.
- **An id, never a URL**, validated again by the embed page.
- `ExerciseVideoChecker` hides or restores on a DEFINITE answer only, and never deletes.

## An exercise that came with a shared routine

- `exercise_sources.link` (V229) decides what the creator's later changes do: `follows`, `fills` (it was here before;
  only an empty picture or video is filled) or `own` (the person changed it). No row reads as `fills`.
- `ExerciseComparison` is the one answer, for what an update SAYS and what it DOES. Names never follow.
- The source id is looked up before the name. Any write to an own exercise's picture, muscles, load type or video calls
  `ExerciseSourceRepository.nowTheirs` and `RoutineVersions.exerciseChanged`.

## Aliases and search

- **Search only**: never shown as the name, written to History, or matched by the duplicate check.
- Ranking: whole name, whole alias, name tiers, alias tiers, both together, then main muscle; ties by fewest words. A
  plain word's alias ("Squat") decides which exercise leads for it. History's filter is name-only.
- **Three copies** (`exerciseSearch.js`, `ExerciseSearch.java`, `ExerciseSearch.swift`) change together,
  checked by `shared/exercise-search/cases.json`. No aliases for plurals or hyphens, or
  with "alternating" and the like: search reads the first two and drops the last when nothing is found.
- A household's own exercise hides its library twin in search only. Never merge or rename either row.

## Pictures

- A KEY per row (never a URL), in its own table: a column on `exercises` would move every
  `row_version` and make every device re-download History.
- Every library exercise has one, and every file has a key. Library rows change by migration only.
- **A household's own exercise borrows one**: a library drawing's key, or a simple icon's (`icon-…`, no
  file, drawn by `ExerciseIconArt`). The icon list lives in `ExercisePictures.java`, `exerciseIcons.js`
  and `shared/exercise-pictures/icons.json`, and changes in all three.
- **An existing exercise's picture is changed in ONE place**, its About sheet on Log (`OwnExerciseAboutSheet`),
  not Customize. Anyone who may not change it sees no cue.
- **A create ignores an unknown key, never refuses it** (durable write). `PUT /{id}/picture` may refuse.
- The suggested picture and muscles come from one ranker, `closestExercises`: movement words decide,
  equipment only breaks ties.
- **Keep the Help screen's "Exercise data by RepDB (repdb.co)" link** (license), and **never give a
  RepDB image to an AI image model**.
- Missing or failed draws `ExerciseThumb`'s dumbbell through `onError`, never a connectivity check.
- **⚠️ Cached as seen on the web, NEVER precached**: it delays the whole app's offline boot. A redrawn
  picture needs a new key to show at once.
