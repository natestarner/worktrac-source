---
paths:
  - "backend/src/main/java/com/worktrac/backend/membership/**"
  - "backend/src/main/java/com/worktrac/backend/security/**"
  - "backend/src/main/java/com/worktrac/backend/account/**"
  - "backend/src/main/java/com/worktrac/backend/identity/**"
  - "backend/src/main/java/com/worktrac/backend/exercise/**"
  - "backend/src/main/java/com/worktrac/backend/tag/**"
  - "backend/src/main/java/com/worktrac/backend/csvimport/**"
  - "backend/src/main/java/**/*Controller.java"
---

# Who may do what (backend)

Full story and tests: `docs/architecture/backend-reference.md`, "The account is no longer the whole
boundary". Member logins: `member-access.md`.

- `AccountAccess` is resolved once per request by `JwtAuthenticationFilter` and passed explicitly.
- `@RequiresPermission`: household-scoped is checked by the interceptor; `personScoped` by a service
  guard; `anyMember` by membership. `HandlerPermissionCoverageTest` checks only that one is present.
- **⚠️ What the interceptor can't decide carries the weaker permission and is refused in the SERVICE**
  (`mayEditSharedResource` on exercise and tag edits). Only `MemberPermissionsTest` notices if that
  check goes.
- **`PermissionInterceptor` throws `ForbiddenException`, never `sendError`**, which turns a 403 into a
  401. MockMvc can't catch it.

## Shared exercises and tags

- **Creator stamps are set once, never transferred.** Null fails closed for a member, open for the owner.
- **Four paths create shared resources and must stamp them**: `ExerciseService.add`,
  `TagService.getOrCreate` (from exercise tags, routine tags and the importer), `CsvImportService.write`.
- **A create may never throw on a permission**: it is a durable write, and a 403 loses it with every set
  behind it.
- **A member renames only what nobody ELSE uses.** 403 is "not yours"; 409 is "yours, but in use".
  Never merge them. The owner is exempt. `requireSelfPersonId()` throws rather than return null.
- **Delete follows that for tags, NOT exercises**: exercises have no member delete. A tag on another
  person's routine counts as in use (`TagService.isUsedByAnotherPerson`), a family routine's always.
- `renamable`, `deletable`, `createdByName` are precomputed by the server. `ExerciseAttributionResolver`
  is batched: call it outside the stream. It mirrors the service's gates and doesn't replace them.
- `createdByName` is only a name and may be null. A member who can't see the whole catalog learns only
  staff names and their own.
- `MembershipDto.ownerName` is resolved for MEMBERS only: `/me` is the hottest endpoint.
- **An unusable exercise id is a 404**, rename included. One the person already logged stays usable, so
  a queued set is never refused.
