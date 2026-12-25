---
paths:
  - "backend/src/test/**"
---

# Backend testing rules

Full narrative: `docs/architecture/testing.md`.

- JUnit 5 + Spring Boot Test. Minimum bar: a test for any new endpoint or user-facing feature.
- **Every integration test (Spring context + database) extends
  `support/AbstractIntegrationTest.java`**, which starts ONE singleton `MSSQLServerContainer` for
  the whole JVM. 24 classes used to mean 24 containers — that is what crashed on `fs.aio-max-nr`.
  Each class still gets its own isolated database on that one container via a
  `@DynamicPropertySource` method calling `registerDatasource`, so per-class data isolation is
  unchanged.
- ⚠️ **THAT `@DynamicPropertySource` METHOD IS NOT OPTIONAL, AND OMITTING IT FAILS SILENTLY ON THE
  ONE MACHINE THAT WOULD NOTICE.** `extends AbstractIntegrationTest` alone registers no datasource,
  so the context falls back to `application-local.yml` — i.e. **`localhost:1434`, the developer's
  own SQL Server**. The class then passes locally against real dev data and fails in CI, where
  nothing is listening there, with `Connection refused` buried under a `FlywaySqlUnableToConnect`
  wrapped in two `BeanCreationException`s. Worse, Spring's context-failure threshold is 1, so the
  first class to do this poisons every later class sharing that context and the report names
  eighteen failures with one cause.

  It is not enough that the base class's javadoc says so — `RosterTest` and `CheckInTest` both
  shipped without it and were caught only by a CI run during `/deploy-to-lower`. **Copy the method
  when you create the class:**

  ```java
  @DynamicPropertySource
  static void datasource(DynamicPropertyRegistry registry) {
      registerDatasource(registry, MyNewTest.class);
  }
  ```

  It cannot be hoisted into the base class: a static `@DynamicPropertySource` has no way to learn
  which concrete subclass triggered it, which is why each one passes its own identity. The one-line
  audit, when a context failure looks like this:

  ```bash
  for f in $(grep -rl "extends AbstractIntegrationTest" backend/src/test); do
    grep -q registerDatasource "$f" || echo "MISSING: $f"
  done
  ```
- **CI splits the classes over three runners** (`scripts/backend-test-shard.sh`), each with its own JVM
  and container. Classes are found by name, so a new one needs no registering.
- **Integration tests hash passwords at BCrypt strength 4** (`support/FastPasswordHashing`, imported by the
  base class). Production's 10 is pinned by `SecurityConfigPasswordStrengthTest`.
- Before a PR run `bash scripts/test-backend.sh related`, not everything: the PR runs everything, faster.
- `bash scripts/test-backend.sh unit` runs just the ~10 non-container unit classes (seconds, not
  minutes) via `-DexcludedGroups=integration`. `bash scripts/test-backend.sh` or plain
  `mvn verify` runs everything.

## ⚠️ Every integration test needs `@MockitoBean EmailService` — even one that sends no mail

`EmailService`'s constructor builds a live Azure `EmailClient` from `app.email.connection-string`
and has **no guard for an empty value**, so without the mock the whole `ApplicationContext` fails
to load with `'connectionString' cannot be an empty string` and every test in the class errors.

**This is a local-vs-CI divergence that a green local run cannot catch.** `application-local.yml`
reads `${ACS_EMAIL_CONNECTION_STRING:}`, and a developer machine set up for local dev has that
variable exported — so the real client builds fine locally and the missing mock is invisible. CI
has it empty. `MembershipBackfillTest` shipped without it, passed locally, and failed `backend-ci`
with six context-load errors.

Reproduce CI's condition before pushing a new integration test:
`ACS_EMAIL_CONNECTION_STRING= bash scripts/test-backend.sh`

## Class-level parallelism is deliberately 1 — do not raise it

`junit-platform.properties` is back at 1, not the 4 it briefly was, after **two independent real
concurrency bugs**:

1. Spring Boot's `LogbackLoggingSystem` resets the JVM-shared Logback `LoggerContext` on every new
   context startup, silently detaching a manually-attached test appender (`LogCaptor`). A
   reset-resistant re-attach hook did **not** reliably fix it. Fixed by marking that one class
   `@Isolated`. **If a future test needs `LogCaptor`, mark it `@Isolated` too** rather than relying
   on cross-request log ordering under parallelism.
2. A separate Mockito `UnfinishedStubbing` failure in `PasswordResetControllerTest`, seen only on
   the real CI runner. **Root-caused 2026-10-16, and not a parallelism bug:** it recurred at
   parallelism=1. See "Stub `EmailService` only while no email is in flight" below.

Re-enabling parallelism needs: (a) ~~root-causing the Mockito failure~~ done,
(b) auditing the other 23 classes for both failure classes, (c) several green **CI** runs at the
target parallelism.

## ⚠️ Stub `EmailService` only while no email is in flight

Every email goes out from an `@Async("emailTaskExecutor")` listener on a pool thread. Mockito
stubbing is **not** safe against the mock being invoked on another thread mid-stub:
`doThrow(...).when(emailService)` parks the answer on the mock, and a pool thread calling *any*
method before the stubbed call lands takes it. The test thread then fails with
`UnfinishedStubbingException` ("detected here" at the `when` line, thrown from the next one). That
was `PasswordResetControllerTest`'s CI-only flake: `registerRealUser`'s registration success email
was still in flight when the next line stubbed.

- **After anything that sends email, call `EmailTestSupport.awaitEmailsIdle(emailTaskExecutor)`
  before stubbing.** Tasks are submitted at commit, so once MockMvc returns, an idle pool means no
  thread is about to touch the mock.
- **A class that stubs `EmailService` also waits in `@AfterEach`**, so one test's sends can't land
  in the next test's stubbing or in Spring's post-test mock reset. `PasswordResetControllerTest`,
  `AuthControllerTest` and `RegistrationAuditServiceTest` do; copy them.
- It never reproduces on demand locally (the window is microseconds). Two threads and one mock
  reproduce it deterministically if you need to see it.
