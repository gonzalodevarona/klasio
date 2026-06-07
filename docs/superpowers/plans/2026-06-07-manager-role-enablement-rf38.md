# RF-38 Manager Role Enablement — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a superadmin enable/disable the Manager role per tenant via a `managersEnabled` flag, gating manager creation, plan-manager requirement, payment delegation, and manager navigation — blocked from disabling while managers are still in use.

**Architecture:** The flag lives on the `Tenant` aggregate (tenant module owns it). A single shared `ManagersEnabledPort` lets other modules read it for guards. The disable path queries three small count ports (active managers, plans with manager, pending-manager-activation memberships) implemented as adapters inside the owning modules; any blocker → HTTP 409 with counts. Every toggle emits a domain event audited by `AuditEventListener`.

**Tech Stack:** Java 21, Spring Boot 3.4, Spring Data JPA, Flyway, JUnit 5 + Mockito; Next.js 15 + React 19 + TypeScript + next-intl, Jest.

**Conventions for every commit:** Conventional Commits, imperative lowercase. **Do NOT add `Co-Authored-By` or any third-party credit** (project rule). Backend tests run from `api/`: `cd api && ./mvnw test -Dtest=<ClassName>`. Frontend tests run from `web/`: `cd web && npm test -- <pattern>`.

---

## File Map

**Backend — create**
- `api/src/main/resources/db/migration/V072__add_managers_enabled_and_optional_plan_manager.sql`
- `api/src/main/resources/db/migration/V073__add_manager_enablement_audit_action_types.sql`
- `api/src/main/java/com/klasio/tenant/domain/event/TenantManagersEnabled.java`
- `api/src/main/java/com/klasio/tenant/domain/event/TenantManagersDisabled.java`
- `api/src/main/java/com/klasio/tenant/application/port/ActiveManagerCountPort.java`
- `api/src/main/java/com/klasio/tenant/application/port/PlansWithManagerCountPort.java`
- `api/src/main/java/com/klasio/tenant/application/port/PendingManagerActivationCountPort.java`
- `api/src/main/java/com/klasio/tenant/application/port/input/SetManagersEnabledUseCase.java`
- `api/src/main/java/com/klasio/tenant/application/dto/SetManagersEnabledCommand.java`
- `api/src/main/java/com/klasio/tenant/application/service/SetManagersEnabledService.java`
- `api/src/main/java/com/klasio/shared/infrastructure/exception/ManagersInUseException.java`
- `api/src/main/java/com/klasio/shared/application/port/ManagersEnabledPort.java`
- `api/src/main/java/com/klasio/tenant/infrastructure/adapter/ManagersEnabledAdapter.java`
- `api/src/main/java/com/klasio/auth/infrastructure/adapter/ActiveManagerCountAdapter.java`
- `api/src/main/java/com/klasio/program/infrastructure/adapter/PlansWithManagerCountAdapter.java`
- `api/src/main/java/com/klasio/membership/infrastructure/adapter/PendingManagerActivationCountAdapter.java`

**Backend — modify**
- `Tenant.java`, `TenantJpaEntity.java`, `TenantMapper.java` (tenant module)
- `CreateTenantCommand.java`, `CreateTenantService.java`, `TenantController.java`, `TenantDetail.java`, `MeTenantController.java`, `GetTenantDetailService.java` (if it builds TenantDetail)
- `AuditEventListener.java`
- `SpringDataUserRepository.java`, `SpringDataProgramPlanRepository.java`, `SpringDataMembershipRepository.java` (count queries)
- `ProgramPlan.java`, `ProgramPlanJpaEntity.java`, `CreateProgramPlanService.java`, `UpdateProgramPlanService.java`
- `AssignRoleService.java`, `CreateManagerService.java`
- `ApproveProofService.java`, `ActivateMembershipService.java`
- A `@RestControllerAdvice` exception handler for `ManagersInUseException` (find the existing global handler)

**Frontend — modify**
- `web/src/app/api/me/tenant/route.ts` (proxy passthrough already returns body; verify field flows)
- `web/src/hooks/useManagersEnabled.ts` (create)
- `web/src/components/layout/Sidebar.tsx`
- `web/src/components/programs/ProgramPlanForm.tsx`
- `web/src/components/payment-proofs/ProofReviewModal.tsx`
- `web/src/components/tenants/TenantForm.tsx`, `web/src/components/tenants/TenantDetail.tsx`, `web/src/hooks/useTenants.ts`
- `web/messages/en.json`, `web/messages/es.json`

**Docs (at completion)**
- `functional-requirements.md`, `CLAUDE.md`

---

# Phase A — Data model + Tenant flag

## Task 1: Flyway migrations

**Files:**
- Create: `api/src/main/resources/db/migration/V072__add_managers_enabled_and_optional_plan_manager.sql`
- Create: `api/src/main/resources/db/migration/V073__add_manager_enablement_audit_action_types.sql`

- [ ] **Step 1: Write V072**

```sql
-- RF-38: per-tenant Manager-role enablement.
-- Default TRUE preserves current behavior for all existing tenants.
ALTER TABLE tenants ADD COLUMN managers_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- When the manager layer is disabled, a plan no longer requires an assigned manager.
ALTER TABLE program_plans ALTER COLUMN manager_id DROP NOT NULL;
```

- [ ] **Step 2: Write V073**

First read the most recent action-type constraint definition to copy its full list:
Run: `grep -rl "chk_audit_action_type" api/src/main/resources/db/migration/ | sort | tail -1`
Open that file, copy every value currently inside `action_type IN ( ... )`, then write V073 redefining the constraint with the two new values appended:

```sql
-- RF-38: audit action types for manager-role enablement toggles.
ALTER TABLE audit_log DROP CONSTRAINT chk_audit_action_type;
ALTER TABLE audit_log ADD CONSTRAINT chk_audit_action_type CHECK (action_type IN (
    -- <PASTE the full existing list of values here, unchanged>
    'TENANT_MANAGERS_ENABLED',
    'TENANT_MANAGERS_DISABLED'
));
```

> Ownership note (project Flyway rule): these `ALTER`s require `tenants`, `program_plans`, and `audit_log` to be owned by `klasio_app`. If a local DB was reseeded as `postgres`, run the ownership-reassign recovery snippet from CLAUDE.md before starting the app.

- [ ] **Step 3: Verify migrations apply**

Run: `cd api && ./mvnw -q -Dtest=*IntegrationTest -Dsurefire.failIfNoSpecifiedTests=false test` (or start the app; Flyway runs on boot). Expected: no Flyway failure, both migrations applied.

- [ ] **Step 4: Commit**

```bash
git add api/src/main/resources/db/migration/V072__add_managers_enabled_and_optional_plan_manager.sql api/src/main/resources/db/migration/V073__add_manager_enablement_audit_action_types.sql
git commit -m "feat(tenant): add managers_enabled column and optional plan manager (RF-38)"
```

---

## Task 2: Persist the flag (JPA entity + mapper)

**Files:**
- Modify: `api/src/main/java/com/klasio/tenant/infrastructure/persistence/TenantJpaEntity.java`
- Modify: `api/src/main/java/com/klasio/tenant/infrastructure/persistence/TenantMapper.java`
- Test: `api/src/test/java/com/klasio/tenant/infrastructure/persistence/JpaTenantRepositoryIntegrationTest.java`

- [ ] **Step 1: Write the failing test**

Add to `JpaTenantRepositoryIntegrationTest` (mirror an existing save/findById test in that file):

```java
@Test
void persistsAndReadsManagersEnabledFlag() {
    Tenant tenant = Tenant.create("Liga X", "Tennis", "es", "America/Bogota",
            new TenantSlug("liga-x"),
            new ContactInfo("a@b.com", "3001234567", "+57", "St 1", "City", "State", "Colombia"),
            UUID.randomUUID(), null);
    // default is enabled
    repository.save(tenant);

    Tenant loaded = repository.findById(tenant.getId().value()).orElseThrow();
    assertThat(loaded.isManagersEnabled()).isTrue();
}
```

> `Tenant.create(...)` keeps its current 8-arg signature (managersEnabled defaults true internally — Task 3). `isManagersEnabled()` is added in Task 3; this integration test will only compile after Task 3. If executing strictly task-by-task, write this test in Task 3's commit instead. Order chosen here groups persistence concerns; either is fine as long as entity+mapper+domain land together before running.

- [ ] **Step 2: Add the column field to `TenantJpaEntity`**

```java
@Column(name = "managers_enabled", nullable = false)
private boolean managersEnabled = true;

public boolean isManagersEnabled() { return managersEnabled; }
public void setManagersEnabled(boolean managersEnabled) { this.managersEnabled = managersEnabled; }
```

- [ ] **Step 3: Map it in `TenantMapper`**

In `toDomain(...)`, pass the flag into `Tenant.reconstitute(...)` (the reconstitute signature gains the parameter in Task 3 — add `entity.isManagersEnabled()` as the final argument). In `toEntity(...)` add:

```java
entity.setManagersEnabled(tenant.isManagersEnabled());
```

- [ ] **Step 4: Run after Task 3 lands** (entity/mapper/domain compile together). Run: `cd api && ./mvnw test -Dtest=JpaTenantRepositoryIntegrationTest`. Expected: PASS.

- [ ] **Step 5: Commit (combine with Task 3 if executing strictly)**

```bash
git add api/src/main/java/com/klasio/tenant/infrastructure/persistence/TenantJpaEntity.java api/src/main/java/com/klasio/tenant/infrastructure/persistence/TenantMapper.java
git commit -m "feat(tenant): persist managers_enabled flag (RF-38)"
```

---

## Task 3: Tenant domain — field, create default, transitions, events

**Files:**
- Create: `api/src/main/java/com/klasio/tenant/domain/event/TenantManagersEnabled.java`
- Create: `api/src/main/java/com/klasio/tenant/domain/event/TenantManagersDisabled.java`
- Modify: `api/src/main/java/com/klasio/tenant/domain/model/Tenant.java`
- Test: `api/src/test/java/com/klasio/tenant/domain/model/TenantTest.java`

- [ ] **Step 1: Write the failing tests**

Add to `TenantTest`:

```java
@Test
void createDefaultsManagersEnabledToTrue() {
    Tenant tenant = newTenant(); // existing helper, or inline Tenant.create(...)
    assertThat(tenant.isManagersEnabled()).isTrue();
}

@Test
void disableManagersFlipsFlagAndEmitsEvent() {
    Tenant tenant = newTenant();
    tenant.clearDomainEvents();
    UUID actor = UUID.randomUUID();

    tenant.disableManagers(actor);

    assertThat(tenant.isManagersEnabled()).isFalse();
    assertThat(tenant.getDomainEvents())
            .singleElement()
            .isInstanceOf(TenantManagersDisabled.class);
    TenantManagersDisabled e = (TenantManagersDisabled) tenant.getDomainEvents().get(0);
    assertThat(e.previousValue()).isTrue();
    assertThat(e.newValue()).isFalse();
    assertThat(e.actorId()).isEqualTo(actor);
}

@Test
void enableManagersFlipsFlagAndEmitsEvent() {
    Tenant tenant = newTenant();
    tenant.disableManagers(UUID.randomUUID());
    tenant.clearDomainEvents();
    UUID actor = UUID.randomUUID();

    tenant.enableManagers(actor);

    assertThat(tenant.isManagersEnabled()).isTrue();
    assertThat(tenant.getDomainEvents())
            .singleElement()
            .isInstanceOf(TenantManagersEnabled.class);
}

@Test
void togglingToSameValueIsNoOp() {
    Tenant tenant = newTenant(); // already enabled
    tenant.clearDomainEvents();
    tenant.enableManagers(UUID.randomUUID());
    assertThat(tenant.getDomainEvents()).isEmpty();
    assertThat(tenant.isManagersEnabled()).isTrue();
}
```

> If `TenantTest` has no `newTenant()` helper, inline `Tenant.create("L","Tennis","es","America/Bogota", new TenantSlug("l"), new ContactInfo("a@b.com","3001234567","+57","s","c","st","Colombia"), UUID.randomUUID(), null)`.

- [ ] **Step 2: Run to verify failure**

Run: `cd api && ./mvnw test -Dtest=TenantTest`
Expected: FAIL (compilation — `disableManagers`, `enableManagers`, `isManagersEnabled`, event types missing).

- [ ] **Step 3: Create the event records**

`TenantManagersEnabled.java`:
```java
package com.klasio.tenant.domain.event;

import com.klasio.shared.domain.DomainEvent;
import java.time.Instant;
import java.util.UUID;

public record TenantManagersEnabled(
        UUID tenantId,
        UUID actorId,
        boolean previousValue,
        boolean newValue,
        Instant occurredAt
) implements DomainEvent {
}
```

`TenantManagersDisabled.java`: identical shape, class name `TenantManagersDisabled`.

- [ ] **Step 4: Modify `Tenant`**

- Add field: `private boolean managersEnabled;`
- In the private constructor add a `boolean managersEnabled` parameter and assign it.
- In `create(...)`: after constructing, the flag defaults `true`. Simplest: pass `true` into the constructor call. Keep the public `create(...)` signature unchanged (8 args) so existing callers don't break.
- In `reconstitute(...)`: add a trailing `boolean managersEnabled` parameter, pass it to the constructor. (Update the only caller, `TenantMapper.toDomain`, from Task 2.)
- Add transitions:

```java
public void enableManagers(UUID actorId) {
    if (this.managersEnabled) return; // idempotent no-op
    this.managersEnabled = true;
    domainEvents.add(new TenantManagersEnabled(id.value(), actorId, false, true, Instant.now()));
}

public void disableManagers(UUID actorId) {
    if (!this.managersEnabled) return; // idempotent no-op
    this.managersEnabled = false;
    domainEvents.add(new TenantManagersDisabled(id.value(), actorId, true, false, Instant.now()));
}

public boolean isManagersEnabled() { return managersEnabled; }
```

> The domain runs NO blocker checks here — blocker validation is in `SetManagersEnabledService` (Task 8).

- [ ] **Step 5: Run to verify pass**

Run: `cd api && ./mvnw test -Dtest=TenantTest,JpaTenantRepositoryIntegrationTest`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add api/src/main/java/com/klasio/tenant/domain api/src/main/java/com/klasio/tenant/infrastructure/persistence api/src/test/java/com/klasio/tenant/domain/model/TenantTest.java api/src/test/java/com/klasio/tenant/infrastructure/persistence/JpaTenantRepositoryIntegrationTest.java
git commit -m "feat(tenant): add enable/disable managers transitions and events (RF-38)"
```

---

## Task 4: Audit the toggle events

**Files:**
- Modify: `api/src/main/java/com/klasio/audit/infrastructure/persistence/AuditEventListener.java`
- Test: the existing audit listener test (find with `find api/src/test -name 'AuditEventListenerTest.java'`); if none, add a focused one.

- [ ] **Step 1: Write the failing test**

In the audit listener test (mirror the `onTenantCreated` test pattern):

```java
@Test
void recordsManagersDisabledAuditEntry() {
    UUID tenantId = UUID.randomUUID();
    UUID actor = UUID.randomUUID();
    listener.onTenantManagersDisabled(
            new TenantManagersDisabled(tenantId, actor, true, false, Instant.now()));

    ArgumentCaptor<AuditLogEntry> captor = ArgumentCaptor.forClass(AuditLogEntry.class);
    verify(auditLogRepository).save(captor.capture());
    AuditLogEntry e = captor.getValue();
    assertThat(e.actionType()).isEqualTo("TENANT_MANAGERS_DISABLED");
    assertThat(e.actorId()).isEqualTo(actor);
    assertThat(e.entityType()).isEqualTo("TENANT");
    assertThat(e.entityId()).isEqualTo(tenantId);
}
```

> Match accessor names to the real `AuditLogEntry` (it is constructed positionally as `(id, actionType, actorId, entityType, entityId, occurredAt, details)`; use whatever getters/record accessors exist).

- [ ] **Step 2: Run to verify failure**

Run: `cd api && ./mvnw test -Dtest=AuditEventListenerTest`
Expected: FAIL (method `onTenantManagersDisabled` missing).

- [ ] **Step 3: Add the two handlers**

```java
@EventListener
public void onTenantManagersEnabled(TenantManagersEnabled event) {
    log.info("Recording audit log for managers enabled: tenantId={}", event.tenantId());
    String details = toJson(Map.of(
            "previousValue", event.previousValue(),
            "newValue", event.newValue()));
    auditLogRepository.save(new AuditLogEntry(
            UUID.randomUUID(), "TENANT_MANAGERS_ENABLED", event.actorId(),
            "TENANT", event.tenantId(), event.occurredAt(), details));
}

@EventListener
public void onTenantManagersDisabled(TenantManagersDisabled event) {
    log.info("Recording audit log for managers disabled: tenantId={}", event.tenantId());
    String details = toJson(Map.of(
            "previousValue", event.previousValue(),
            "newValue", event.newValue()));
    auditLogRepository.save(new AuditLogEntry(
            UUID.randomUUID(), "TENANT_MANAGERS_DISABLED", event.actorId(),
            "TENANT", event.tenantId(), event.occurredAt(), details));
}
```

Add the two imports for `TenantManagersEnabled` / `TenantManagersDisabled`.

- [ ] **Step 4: Run to verify pass**

Run: `cd api && ./mvnw test -Dtest=AuditEventListenerTest`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/main/java/com/klasio/audit api/src/test/java/com/klasio/audit
git commit -m "feat(audit): record manager-enablement toggle events (RF-38)"
```

---

## Task 5: Expose flag through create + read DTOs

**Files:**
- Modify: `CreateTenantCommand.java`, `CreateTenantService.java`, `TenantController.java`, `TenantDetail.java`, `MeTenantController.java`
- Test: `api/src/test/java/com/klasio/tenant/infrastructure/web/MeTenantControllerIntegrationTest.java`, `TenantControllerIntegrationTest.java`

- [ ] **Step 1: Write the failing test (me/tenant exposes flag)**

In `MeTenantControllerIntegrationTest`, in the happy-path test assert the new field:

```java
.andExpect(jsonPath("$.managersEnabled").value(true));
```

- [ ] **Step 2: Run to verify failure**

Run: `cd api && ./mvnw test -Dtest=MeTenantControllerIntegrationTest`
Expected: FAIL (no `managersEnabled` in JSON).

- [ ] **Step 3: Add `managersEnabled` to `MeTenantController.TenantInfoResponse`**

Add the field to the record + populate from `tenant.isManagersEnabled()`:

```java
record TenantInfoResponse(
        UUID id, String name, String discipline, String language,
        boolean managersEnabled,
        @JsonInclude(JsonInclude.Include.NON_NULL) String logoUrl
) {}
// ...
return ResponseEntity.ok(new TenantInfoResponse(
        tenant.getId().value(), tenant.getName(), tenant.getDiscipline(),
        tenant.getLanguage(), tenant.isManagersEnabled(), logoUrl));
```

- [ ] **Step 4: Add `managersEnabled` to `TenantDetail`**

Add a `boolean managersEnabled` field (place it after `status`) and set it in `fromDomain(...)` from `tenant.isManagersEnabled()`. Update any other `TenantDetail` constructor call sites (compiler will flag them).

- [ ] **Step 5: Accept `managersEnabled` at creation (default true)**

- `CreateTenantCommand`: add `boolean managersEnabled` field.
- `TenantController.createTenant(...)`: add `@RequestParam(value = "managersEnabled", defaultValue = "true") boolean managersEnabled` and pass it into `CreateTenantCommand`.
- `CreateTenantService`: after `Tenant.create(...)`, if `!command.managersEnabled()` call `tenant.disableManagers(command.createdBy())` **before** capturing/`save` so the disabled state and its event persist. (Re-capture `events` after this call, or call disable before the `List.copyOf`.)

```java
Tenant tenant = Tenant.create(/* ...existing 8 args... */);
if (!command.managersEnabled()) {
    tenant.disableManagers(command.createdBy());
}
List<DomainEvent> events = List.copyOf(tenant.getDomainEvents());
tenantRepository.save(tenant);
```

> Creating a tenant with `managersEnabled=false` has no blockers (brand-new tenant), so no guard needed at creation.

- [ ] **Step 6: Run to verify pass**

Run: `cd api && ./mvnw test -Dtest=MeTenantControllerIntegrationTest,TenantControllerIntegrationTest,CreateTenantServiceTest`
Expected: PASS (fix any broken `TenantDetail` call sites surfaced).

- [ ] **Step 7: Commit**

```bash
git add api/src/main/java/com/klasio/tenant api/src/test/java/com/klasio/tenant
git commit -m "feat(tenant): expose managers_enabled in create and read DTOs (RF-38)"
```

---

# Phase B — Toggle use case + blocker aggregation

## Task 6: Blocker ports + exception

**Files:**
- Create: `api/src/main/java/com/klasio/tenant/application/port/ActiveManagerCountPort.java`
- Create: `api/src/main/java/com/klasio/tenant/application/port/PlansWithManagerCountPort.java`
- Create: `api/src/main/java/com/klasio/tenant/application/port/PendingManagerActivationCountPort.java`
- Create: `api/src/main/java/com/klasio/shared/infrastructure/exception/ManagersInUseException.java`

- [ ] **Step 1: Create the three port interfaces**

```java
package com.klasio.tenant.application.port;
import java.util.UUID;
public interface ActiveManagerCountPort { long countActiveManagers(UUID tenantId); }
```
```java
package com.klasio.tenant.application.port;
import java.util.UUID;
public interface PlansWithManagerCountPort { long countPlansWithManager(UUID tenantId); }
```
```java
package com.klasio.tenant.application.port;
import java.util.UUID;
public interface PendingManagerActivationCountPort { long countPendingManagerActivation(UUID tenantId); }
```

- [ ] **Step 2: Create `ManagersInUseException`**

```java
package com.klasio.shared.infrastructure.exception;

public class ManagersInUseException extends RuntimeException {
    private final long activeManagers;
    private final long plansWithManager;
    private final long pendingActivationMemberships;

    public ManagersInUseException(long activeManagers, long plansWithManager,
                                  long pendingActivationMemberships) {
        super("Cannot disable managers while the tenant has active managers, plans with an "
                + "assigned manager, or memberships awaiting manager activation.");
        this.activeManagers = activeManagers;
        this.plansWithManager = plansWithManager;
        this.pendingActivationMemberships = pendingActivationMemberships;
    }

    public long getActiveManagers() { return activeManagers; }
    public long getPlansWithManager() { return plansWithManager; }
    public long getPendingActivationMemberships() { return pendingActivationMemberships; }
}
```

- [ ] **Step 3: Commit** (no behavior yet; compiles)

```bash
git add api/src/main/java/com/klasio/tenant/application/port api/src/main/java/com/klasio/shared/infrastructure/exception/ManagersInUseException.java
git commit -m "feat(tenant): add manager-blocker ports and ManagersInUseException (RF-38)"
```

---

## Task 7: Blocker count adapters + repository queries

**Files:**
- Modify: `api/src/main/java/com/klasio/auth/infrastructure/persistence/SpringDataUserRepository.java`
- Create: `api/src/main/java/com/klasio/auth/infrastructure/adapter/ActiveManagerCountAdapter.java`
- Modify: `api/src/main/java/com/klasio/program/infrastructure/persistence/SpringDataProgramPlanRepository.java`
- Create: `api/src/main/java/com/klasio/program/infrastructure/adapter/PlansWithManagerCountAdapter.java`
- Modify: `api/src/main/java/com/klasio/membership/infrastructure/persistence/SpringDataMembershipRepository.java`
- Create: `api/src/main/java/com/klasio/membership/infrastructure/adapter/PendingManagerActivationCountAdapter.java`
- Test: `api/src/test/java/com/klasio/.../<each>IntegrationTest.java` (one count test per adapter, against the real DB slice used by existing repo IT)

- [ ] **Step 1: Add count query to `SpringDataUserRepository`**

```java
@Query("""
        SELECT COUNT(u) FROM UserJpaEntity u
         WHERE u.tenantId = :tenantId
           AND :role MEMBER OF u.roles
           AND u.status = :status
        """)
long countByTenantIdAndRoleAndStatus(
        @Param("tenantId") UUID tenantId,
        @Param("role") Role role,
        @Param("status") UserStatus status);
```

- [ ] **Step 2: Create `ActiveManagerCountAdapter`**

```java
package com.klasio.auth.infrastructure.adapter;

import com.klasio.auth.domain.model.Role;
import com.klasio.auth.domain.model.UserStatus;
import com.klasio.auth.infrastructure.persistence.SpringDataUserRepository;
import com.klasio.tenant.application.port.ActiveManagerCountPort;
import org.springframework.stereotype.Component;
import java.util.UUID;

@Component
public class ActiveManagerCountAdapter implements ActiveManagerCountPort {
    private final SpringDataUserRepository users;
    public ActiveManagerCountAdapter(SpringDataUserRepository users) { this.users = users; }

    @Override
    public long countActiveManagers(UUID tenantId) {
        return users.countByTenantIdAndRoleAndStatus(tenantId, Role.MANAGER, UserStatus.ACTIVE);
    }
}
```

- [ ] **Step 3: Add count query to `SpringDataProgramPlanRepository`**

```java
long countByTenantIdAndManagerIdIsNotNull(UUID tenantId);
```

- [ ] **Step 4: Create `PlansWithManagerCountAdapter`**

```java
package com.klasio.program.infrastructure.adapter;

import com.klasio.program.infrastructure.persistence.SpringDataProgramPlanRepository;
import com.klasio.tenant.application.port.PlansWithManagerCountPort;
import org.springframework.stereotype.Component;
import java.util.UUID;

@Component
public class PlansWithManagerCountAdapter implements PlansWithManagerCountPort {
    private final SpringDataProgramPlanRepository plans;
    public PlansWithManagerCountAdapter(SpringDataProgramPlanRepository plans) { this.plans = plans; }

    @Override
    public long countPlansWithManager(UUID tenantId) {
        return plans.countByTenantIdAndManagerIdIsNotNull(tenantId);
    }
}
```

- [ ] **Step 5: Add count query to `SpringDataMembershipRepository`**

```java
long countByTenantIdAndStatus(UUID tenantId, String status);
```

- [ ] **Step 6: Create `PendingManagerActivationCountAdapter`**

```java
package com.klasio.membership.infrastructure.adapter;

import com.klasio.membership.infrastructure.persistence.SpringDataMembershipRepository;
import com.klasio.tenant.application.port.PendingManagerActivationCountPort;
import org.springframework.stereotype.Component;
import java.util.UUID;

@Component
public class PendingManagerActivationCountAdapter implements PendingManagerActivationCountPort {
    private final SpringDataMembershipRepository memberships;
    public PendingManagerActivationCountAdapter(SpringDataMembershipRepository memberships) {
        this.memberships = memberships;
    }

    @Override
    public long countPendingManagerActivation(UUID tenantId) {
        return memberships.countByTenantIdAndStatus(tenantId, "PENDING_MANAGER_ACTIVATION");
    }
}
```

- [ ] **Step 7: Write one count integration test per adapter**

Add a focused `@DataJpaTest`-style or existing-IT-style test asserting each derived/JPQL count returns the right number for a seeded tenant (e.g. seed 2 ACTIVE managers + 1 INACTIVE → `countActiveManagers == 2`; seed plan with managerId null and one not-null → count == 1; seed membership status `PENDING_MANAGER_ACTIVATION` → count == 1). Follow the existing repository integration test setup in each module.

- [ ] **Step 8: Run to verify pass**

Run: `cd api && ./mvnw test -Dtest=*CountAdapter*Test`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add api/src/main/java/com/klasio/auth api/src/main/java/com/klasio/program api/src/main/java/com/klasio/membership api/src/test/java/com/klasio
git commit -m "feat(tenant): add manager-blocker count adapters (RF-38)"
```

---

## Task 8: SetManagersEnabledService

**Files:**
- Create: `api/src/main/java/com/klasio/tenant/application/port/input/SetManagersEnabledUseCase.java`
- Create: `api/src/main/java/com/klasio/tenant/application/dto/SetManagersEnabledCommand.java`
- Create: `api/src/main/java/com/klasio/tenant/application/service/SetManagersEnabledService.java`
- Test: `api/src/test/java/com/klasio/tenant/application/service/SetManagersEnabledServiceTest.java`

- [ ] **Step 1: Write the failing tests (Mockito)**

```java
@ExtendWith(MockitoExtension.class)
class SetManagersEnabledServiceTest {

    @Mock TenantRepository tenantRepository;
    @Mock ApplicationEventPublisher eventPublisher;
    @Mock TenantCacheEviction cacheEviction;
    @Mock ActiveManagerCountPort activeManagerCountPort;
    @Mock PlansWithManagerCountPort plansWithManagerCountPort;
    @Mock PendingManagerActivationCountPort pendingPort;

    @InjectMocks SetManagersEnabledService service;

    private Tenant enabledTenant() {
        return Tenant.create("L", "Tennis", "es", "America/Bogota", new TenantSlug("l"),
                new ContactInfo("a@b.com", "3001234567", "+57", "s", "c", "st", "Colombia"),
                UUID.randomUUID(), null);
    }

    @Test
    void disableSucceedsWhenNoBlockers() {
        Tenant t = enabledTenant();
        when(tenantRepository.findBySlug("l")).thenReturn(Optional.of(t));
        when(activeManagerCountPort.countActiveManagers(any())).thenReturn(0L);
        when(plansWithManagerCountPort.countPlansWithManager(any())).thenReturn(0L);
        when(pendingPort.countPendingManagerActivation(any())).thenReturn(0L);

        service.execute(new SetManagersEnabledCommand("l", false, UUID.randomUUID()));

        assertThat(t.isManagersEnabled()).isFalse();
        verify(tenantRepository).save(t);
        verify(eventPublisher).publishEvent(any(TenantManagersDisabled.class));
    }

    @Test
    void disableBlockedReportsCounts() {
        Tenant t = enabledTenant();
        when(tenantRepository.findBySlug("l")).thenReturn(Optional.of(t));
        when(activeManagerCountPort.countActiveManagers(any())).thenReturn(2L);
        when(plansWithManagerCountPort.countPlansWithManager(any())).thenReturn(1L);
        when(pendingPort.countPendingManagerActivation(any())).thenReturn(3L);

        ManagersInUseException ex = catchThrowableOfType(
                () -> service.execute(new SetManagersEnabledCommand("l", false, UUID.randomUUID())),
                ManagersInUseException.class);

        assertThat(ex.getActiveManagers()).isEqualTo(2L);
        assertThat(ex.getPlansWithManager()).isEqualTo(1L);
        assertThat(ex.getPendingActivationMemberships()).isEqualTo(3L);
        assertThat(t.isManagersEnabled()).isTrue();
        verify(tenantRepository, never()).save(any());
    }

    @Test
    void enableIsUnconstrainedAndSkipsBlockerQueries() {
        Tenant t = enabledTenant();
        t.disableManagers(UUID.randomUUID());
        t.clearDomainEvents();
        when(tenantRepository.findBySlug("l")).thenReturn(Optional.of(t));

        service.execute(new SetManagersEnabledCommand("l", true, UUID.randomUUID()));

        assertThat(t.isManagersEnabled()).isTrue();
        verify(activeManagerCountPort, never()).countActiveManagers(any());
        verify(eventPublisher).publishEvent(any(TenantManagersEnabled.class));
    }

    @Test
    void noOpWhenAlreadyInTargetState() {
        Tenant t = enabledTenant(); // already enabled
        when(tenantRepository.findBySlug("l")).thenReturn(Optional.of(t));

        service.execute(new SetManagersEnabledCommand("l", true, UUID.randomUUID()));

        verify(tenantRepository, never()).save(any());
        verifyNoInteractions(eventPublisher);
    }
}
```

- [ ] **Step 2: Run to verify failure**

Run: `cd api && ./mvnw test -Dtest=SetManagersEnabledServiceTest`
Expected: FAIL (types missing).

- [ ] **Step 3: Create command + use case interface**

```java
package com.klasio.tenant.application.dto;
import java.util.UUID;
public record SetManagersEnabledCommand(String slug, boolean enabled, UUID actorId) {}
```
```java
package com.klasio.tenant.application.port.input;
import com.klasio.tenant.application.dto.SetManagersEnabledCommand;
import com.klasio.tenant.domain.model.Tenant;
public interface SetManagersEnabledUseCase { Tenant execute(SetManagersEnabledCommand command); }
```

- [ ] **Step 4: Implement the service**

```java
package com.klasio.tenant.application.service;

import com.klasio.shared.domain.DomainEvent;
import com.klasio.shared.infrastructure.exception.ManagersInUseException;
import com.klasio.shared.infrastructure.exception.TenantNotFoundException;
import com.klasio.tenant.application.dto.SetManagersEnabledCommand;
import com.klasio.tenant.application.port.ActiveManagerCountPort;
import com.klasio.tenant.application.port.PendingManagerActivationCountPort;
import com.klasio.tenant.application.port.PlansWithManagerCountPort;
import com.klasio.tenant.application.port.input.SetManagersEnabledUseCase;
import com.klasio.tenant.domain.model.Tenant;
import com.klasio.tenant.domain.port.TenantCacheEviction;
import com.klasio.tenant.domain.port.TenantRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@Transactional
public class SetManagersEnabledService implements SetManagersEnabledUseCase {

    private final TenantRepository tenantRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final TenantCacheEviction tenantCacheEviction;
    private final ActiveManagerCountPort activeManagerCountPort;
    private final PlansWithManagerCountPort plansWithManagerCountPort;
    private final PendingManagerActivationCountPort pendingManagerActivationCountPort;

    public SetManagersEnabledService(TenantRepository tenantRepository,
                                     ApplicationEventPublisher eventPublisher,
                                     TenantCacheEviction tenantCacheEviction,
                                     ActiveManagerCountPort activeManagerCountPort,
                                     PlansWithManagerCountPort plansWithManagerCountPort,
                                     PendingManagerActivationCountPort pendingManagerActivationCountPort) {
        this.tenantRepository = tenantRepository;
        this.eventPublisher = eventPublisher;
        this.tenantCacheEviction = tenantCacheEviction;
        this.activeManagerCountPort = activeManagerCountPort;
        this.plansWithManagerCountPort = plansWithManagerCountPort;
        this.pendingManagerActivationCountPort = pendingManagerActivationCountPort;
    }

    @Override
    public Tenant execute(SetManagersEnabledCommand command) {
        Tenant tenant = tenantRepository.findBySlug(command.slug())
                .orElseThrow(() -> new TenantNotFoundException(
                        "Tenant with slug '%s' not found".formatted(command.slug())));

        if (tenant.isManagersEnabled() == command.enabled()) {
            return tenant; // idempotent no-op
        }

        java.util.UUID tenantId = tenant.getId().value();

        if (command.enabled()) {
            tenant.enableManagers(command.actorId());
        } else {
            long managers = activeManagerCountPort.countActiveManagers(tenantId);
            long plans = plansWithManagerCountPort.countPlansWithManager(tenantId);
            long pending = pendingManagerActivationCountPort.countPendingManagerActivation(tenantId);
            if (managers > 0 || plans > 0 || pending > 0) {
                throw new ManagersInUseException(managers, plans, pending);
            }
            tenant.disableManagers(command.actorId());
        }

        List<DomainEvent> events = List.copyOf(tenant.getDomainEvents());
        tenantRepository.save(tenant);
        tenantCacheEviction.evictTenant(tenantId);
        tenant.clearDomainEvents();
        events.forEach(eventPublisher::publishEvent);
        return tenant;
    }
}
```

> `@InjectMocks` in the test must include `tenantCacheEviction`; add `@Mock TenantCacheEviction cacheEviction;` (already in Step 1).

- [ ] **Step 5: Run to verify pass**

Run: `cd api && ./mvnw test -Dtest=SetManagersEnabledServiceTest`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add api/src/main/java/com/klasio/tenant/application api/src/test/java/com/klasio/tenant/application/service/SetManagersEnabledServiceTest.java
git commit -m "feat(tenant): add set-managers-enabled use case with blocker guard (RF-38)"
```

---

## Task 9: Toggle endpoint + 409 handler

**Files:**
- Modify: `api/src/main/java/com/klasio/tenant/infrastructure/web/TenantController.java`
- Modify: the global exception handler (`grep -rl "@RestControllerAdvice" api/src/main/java`)
- Test: `api/src/test/java/com/klasio/tenant/infrastructure/web/TenantControllerIntegrationTest.java`

- [ ] **Step 1: Write the failing tests**

In `TenantControllerIntegrationTest`:

```java
@Test
void superadminCanDisableManagers() throws Exception {
    // arrange: a tenant with no blockers (mock the count ports as 0 if MockBeans are used)
    mockMvc.perform(patch("/api/v1/tenants/{slug}/managers-enabled", slug)
                    .with(/* superadmin auth used elsewhere in this test class */)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"enabled\":false}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.managersEnabled").value(false));
}

@Test
void disableBlockedReturns409WithCounts() throws Exception {
    // arrange: seed/mocks so blocker counts > 0
    mockMvc.perform(patch("/api/v1/tenants/{slug}/managers-enabled", slug)
                    .with(/* superadmin auth */)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"enabled\":false}"))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.blockers.activeManagers").exists())
            .andExpect(jsonPath("$.blockers.plansWithManager").exists())
            .andExpect(jsonPath("$.blockers.pendingActivationMemberships").exists());
}

@Test
void nonSuperadminCannotToggle() throws Exception {
    mockMvc.perform(patch("/api/v1/tenants/{slug}/managers-enabled", slug)
                    .with(/* admin auth */)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"enabled\":false}"))
            .andExpect(status().isForbidden());
}
```

> Follow the auth-stubbing approach already used in `TenantControllerIntegrationTest` (it must already authenticate as SUPERADMIN for create/deactivate). For the blocker test, use the same blocker-port beans — either seed real rows or register `@MockBean` count ports returning > 0.

- [ ] **Step 2: Run to verify failure**

Run: `cd api && ./mvnw test -Dtest=TenantControllerIntegrationTest`
Expected: FAIL (404/405 — endpoint missing).

- [ ] **Step 3: Add the endpoint to `TenantController`**

Inject `SetManagersEnabledUseCase` via the constructor. Add:

```java
public record SetManagersEnabledRequest(boolean enabled) {}

@PatchMapping("/{slug}/managers-enabled")
public ResponseEntity<TenantResponseDto.TenantDetailResponse> setManagersEnabled(
        @PathVariable String slug,
        @RequestBody SetManagersEnabledRequest request) {

    UUID userId = extractUserId();
    Tenant tenant = setManagersEnabledUseCase.execute(
            new SetManagersEnabledCommand(slug, request.enabled(), userId));

    String logoUrl = tenant.getLogoKey() != null
            ? logoStorage.generatePresignedUrl(tenant.getLogoKey()) : null;
    return ResponseEntity.ok(
            TenantResponseDto.TenantDetailResponse.fromDomainWithLogoUrl(tenant, logoUrl));
}
```

> `TenantResponseDto.TenantDetailResponse` must include `managersEnabled` — add the field there and in `fromDomainWithLogoUrl(...)` from `tenant.isManagersEnabled()`. (The `$.managersEnabled` assertion in Step 1 depends on it.)
> The `/api/v1/tenants/**` matcher already enforces `hasRole("SUPERADMIN")`, so the non-superadmin test passes without extra annotations.

- [ ] **Step 4: Map `ManagersInUseException` → 409**

In the global `@RestControllerAdvice`, add:

```java
@ExceptionHandler(ManagersInUseException.class)
public ResponseEntity<Map<String, Object>> handleManagersInUse(ManagersInUseException ex) {
    return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
            "error", "MANAGERS_IN_USE",
            "message", ex.getMessage(),
            "blockers", Map.of(
                    "activeManagers", ex.getActiveManagers(),
                    "plansWithManager", ex.getPlansWithManager(),
                    "pendingActivationMemberships", ex.getPendingActivationMemberships())));
}
```

> Match the response shape to the existing advice's conventions if it uses a typed error DTO instead of `Map`.

- [ ] **Step 5: Run to verify pass**

Run: `cd api && ./mvnw test -Dtest=TenantControllerIntegrationTest`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add api/src/main/java/com/klasio/tenant/infrastructure/web api/src/main/java/com/klasio/shared api/src/test/java/com/klasio/tenant/infrastructure/web/TenantControllerIntegrationTest.java
git commit -m "feat(tenant): add PATCH managers-enabled endpoint with 409 blocker response (RF-38)"
```

---

# Phase C — Shared read port + cross-module guards

## Task 10: Shared `ManagersEnabledPort` + adapter

**Files:**
- Create: `api/src/main/java/com/klasio/shared/application/port/ManagersEnabledPort.java`
- Create: `api/src/main/java/com/klasio/tenant/infrastructure/adapter/ManagersEnabledAdapter.java`
- Test: `api/src/test/java/com/klasio/tenant/infrastructure/adapter/ManagersEnabledAdapterTest.java`

- [ ] **Step 1: Write the failing test**

```java
@ExtendWith(MockitoExtension.class)
class ManagersEnabledAdapterTest {
    @Mock TenantRepository tenantRepository;
    @InjectMocks ManagersEnabledAdapter adapter;

    @Test
    void returnsFlagFromTenant() {
        UUID id = UUID.randomUUID();
        Tenant t = mock(Tenant.class);
        when(t.isManagersEnabled()).thenReturn(false);
        when(tenantRepository.findById(id)).thenReturn(Optional.of(t));
        assertThat(adapter.isManagersEnabled(id)).isFalse();
    }

    @Test
    void defaultsTrueWhenTenantMissing() {
        UUID id = UUID.randomUUID();
        when(tenantRepository.findById(id)).thenReturn(Optional.empty());
        assertThat(adapter.isManagersEnabled(id)).isTrue();
    }
}
```

- [ ] **Step 2: Run to verify failure** — `cd api && ./mvnw test -Dtest=ManagersEnabledAdapterTest` → FAIL (types missing).

- [ ] **Step 3: Create the port**

```java
package com.klasio.shared.application.port;
import java.util.UUID;
public interface ManagersEnabledPort { boolean isManagersEnabled(UUID tenantId); }
```

- [ ] **Step 4: Create the adapter**

```java
package com.klasio.tenant.infrastructure.adapter;

import com.klasio.shared.application.port.ManagersEnabledPort;
import com.klasio.tenant.domain.port.TenantRepository;
import org.springframework.stereotype.Component;
import java.util.UUID;

@Component
public class ManagersEnabledAdapter implements ManagersEnabledPort {
    private final TenantRepository tenantRepository;
    public ManagersEnabledAdapter(TenantRepository tenantRepository) {
        this.tenantRepository = tenantRepository;
    }

    @Override
    public boolean isManagersEnabled(UUID tenantId) {
        // Fail open to "enabled" if the tenant cannot be resolved — never blocks
        // legitimate operations on a malformed/absent tenant context.
        return tenantRepository.findById(tenantId)
                .map(t -> t.isManagersEnabled())
                .orElse(true);
    }
}
```

- [ ] **Step 5: Run to verify pass** — `cd api && ./mvnw test -Dtest=ManagersEnabledAdapterTest` → PASS.

- [ ] **Step 6: Commit**

```bash
git add api/src/main/java/com/klasio/shared/application/port/ManagersEnabledPort.java api/src/main/java/com/klasio/tenant/infrastructure/adapter/ManagersEnabledAdapter.java api/src/test/java/com/klasio/tenant/infrastructure/adapter/ManagersEnabledAdapterTest.java
git commit -m "feat(tenant): add shared ManagersEnabledPort read adapter (RF-38)"
```

---

## Task 11: Program plan — optional manager when disabled

**Files:**
- Modify: `api/src/main/java/com/klasio/program/domain/model/ProgramPlan.java` (relax null check)
- Modify: `api/src/main/java/com/klasio/program/infrastructure/persistence/ProgramPlanJpaEntity.java` (`manager_id` nullable)
- Modify: `CreateProgramPlanService.java`, `UpdateProgramPlanService.java` (conditional rule)
- Test: `api/src/test/java/com/klasio/program/.../CreateProgramPlanServiceTest.java`, `UpdateProgramPlanServiceTest.java`, `ProgramPlanTest.java`

- [ ] **Step 1: Write failing domain test**

In `ProgramPlanTest` (create one if absent):

```java
@Test
void createAllowsNullManager() {
    ProgramPlan plan = ProgramPlan.create(UUID.randomUUID(), UUID.randomUUID(), "Basic",
            ProgramModality.HOURS_BASED, new BigDecimal("100"), 10,
            List.of(), null, UUID.randomUUID());
    assertThat(plan.getManagerId()).isNull();
}
```

- [ ] **Step 2: Write failing service tests**

In `CreateProgramPlanServiceTest` add two cases (mock a `ManagersEnabledPort`):

```java
@Test
void rejectsNullManagerWhenManagersEnabled() {
    when(managersEnabledPort.isManagersEnabled(any())).thenReturn(true);
    // program exists, name free (existing stubs)
    assertThatThrownBy(() -> service.execute(commandWithManager(null)))
            .isInstanceOf(IllegalArgumentException.class);
}

@Test
void allowsNullManagerWhenManagersDisabled() {
    when(managersEnabledPort.isManagersEnabled(any())).thenReturn(false);
    ProgramPlan plan = service.execute(commandWithManager(null));
    assertThat(plan.getManagerId()).isNull();
}
```

(Add the analogous pair to `UpdateProgramPlanServiceTest`.)

- [ ] **Step 3: Run to verify failure** — `cd api && ./mvnw test -Dtest=ProgramPlanTest,CreateProgramPlanServiceTest,UpdateProgramPlanServiceTest` → FAIL.

- [ ] **Step 4: Relax the domain**

In `ProgramPlan.create(...)` and `ProgramPlan.update(...)` remove `Objects.requireNonNull(managerId, ...)`. Keep all other validations. `managerId` is now allowed null.

- [ ] **Step 5: Make the entity column nullable**

In `ProgramPlanJpaEntity`, change:
```java
@Column(name = "manager_id")   // was: nullable = false
private UUID managerId;
```

- [ ] **Step 6: Add the conditional rule in the services**

Inject `ManagersEnabledPort` into `CreateProgramPlanService` and `UpdateProgramPlanService`. Before building/updating the plan:

```java
boolean managersEnabled = managersEnabledPort.isManagersEnabled(command.tenantId());
if (managersEnabled && command.managerId() == null) {
    throw new IllegalArgumentException("Manager id is required when the manager role is enabled");
}
```

- [ ] **Step 7: Run to verify pass** — `cd api && ./mvnw test -Dtest=ProgramPlanTest,CreateProgramPlanServiceTest,UpdateProgramPlanServiceTest` → PASS.

- [ ] **Step 8: Commit**

```bash
git add api/src/main/java/com/klasio/program api/src/test/java/com/klasio/program
git commit -m "feat(program): make plan manager optional when manager role disabled (RF-38)"
```

---

## Task 12: Block manager assignment/creation when disabled

**Files:**
- Modify: `api/src/main/java/com/klasio/auth/application/service/AssignRoleService.java`
- Modify: `api/src/main/java/com/klasio/auth/application/service/CreateManagerService.java`
- Test: `AssignRoleServiceTest.java`, `CreateManagerServiceTest.java`

- [ ] **Step 1: Write failing tests**

In `AssignRoleServiceTest`:
```java
@Test
void rejectsManagerAssignmentWhenManagersDisabled() {
    // target user resolves, assigner is ADMIN above MANAGER, same tenant (existing happy-path stubs)
    when(managersEnabledPort.isManagersEnabled(any())).thenReturn(false);
    assertThatThrownBy(() -> service.assign(commandAssigning(Role.MANAGER)))
            .isInstanceOf(RoleElevationForbiddenException.class); // or a dedicated ManagerRoleDisabledException
}
```

In `CreateManagerServiceTest`:
```java
@Test
void rejectsCreatingManagerWhenManagersDisabled() {
    when(managersEnabledPort.isManagersEnabled(any())).thenReturn(false);
    assertThatThrownBy(() -> service.execute(validCreateManagerCommand()))
            .isInstanceOf(RoleElevationForbiddenException.class);
}
```

> Use `RoleElevationForbiddenException` (already maps to 403) to satisfy AC "create/assign managers no longer possible". If the team prefers a distinct type, create `ManagerRoleDisabledException` mapped to 403/422 — keep it consistent with the chosen exception.

- [ ] **Step 2: Run to verify failure** — `cd api && ./mvnw test -Dtest=AssignRoleServiceTest,CreateManagerServiceTest` → FAIL.

- [ ] **Step 3: Guard `AssignRoleService`**

Inject `ManagersEnabledPort`. After loading `targetUser`, before assigning:
```java
if (command.newRole() == Role.MANAGER
        && !managersEnabledPort.isManagersEnabled(targetUser.getTenantId())) {
    throw new RoleElevationForbiddenException(
            "Manager role is disabled for this tenant");
}
```

- [ ] **Step 4: Guard `CreateManagerService`**

Inject `ManagersEnabledPort`. At the top of `execute(...)`:
```java
if (!managersEnabledPort.isManagersEnabled(command.tenantId())) {
    throw new RoleElevationForbiddenException(
            "Manager role is disabled for this tenant");
}
```

- [ ] **Step 5: Run to verify pass** — PASS.

- [ ] **Step 6: Commit**

```bash
git add api/src/main/java/com/klasio/auth/application/service/AssignRoleService.java api/src/main/java/com/klasio/auth/application/service/CreateManagerService.java api/src/test/java/com/klasio/auth
git commit -m "feat(auth): reject manager creation and assignment when manager role disabled (RF-38)"
```

---

## Task 13: Block payment delegation when disabled

**Files:**
- Modify: `api/src/main/java/com/klasio/membership/application/service/ApproveProofService.java`
- Test: `api/src/test/java/com/klasio/membership/application/service/ApproveProofServiceTest.java`

- [ ] **Step 1: Write the failing test**

```java
@Test
void rejectsDelegationWhenManagersDisabled() {
    // proof + membership resolve (existing happy-path stubs)
    when(managersEnabledPort.isManagersEnabled(any())).thenReturn(false);
    assertThatThrownBy(() -> service.execute(
            new ApproveProofCommand(tenantId, proofId, actorId, /*activateDirectly*/ false)))
            .isInstanceOf(IllegalArgumentException.class); // or ManagerRoleDisabledException
    verify(membershipRepository, never()).save(any());
}

@Test
void allowsDirectActivationWhenManagersDisabled() {
    when(managersEnabledPort.isManagersEnabled(any())).thenReturn(false);
    service.execute(new ApproveProofCommand(tenantId, proofId, actorId, /*activateDirectly*/ true));
    // no exception; proof approved directly (existing assertions)
}
```

- [ ] **Step 2: Run to verify failure** — `cd api && ./mvnw test -Dtest=ApproveProofServiceTest` → FAIL.

- [ ] **Step 3: Guard `ApproveProofService`**

Inject `ManagersEnabledPort`. After loading the membership, before `proof.approve(...)`:
```java
if (!command.activateDirectly()
        && !managersEnabledPort.isManagersEnabled(command.tenantId())) {
    throw new IllegalArgumentException(
            "Delegation to a manager is unavailable: the manager role is disabled for this tenant");
}
```

- [ ] **Step 4: Run to verify pass** — PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/main/java/com/klasio/membership/application/service/ApproveProofService.java api/src/test/java/com/klasio/membership/application/service/ApproveProofServiceTest.java
git commit -m "feat(membership): block manager delegation in payment validation when disabled (RF-38)"
```

---

## Task 14: Explicit guard on manager-actor membership activation

**Files:**
- Modify: `api/src/main/java/com/klasio/membership/application/service/ActivateMembershipService.java`
- Test: `api/src/test/java/com/klasio/membership/application/service/ActivateMembershipServiceTest.java`

- [ ] **Step 1: Write the failing test**

```java
@Test
void rejectsManagerActivationWhenManagersDisabled() {
    Membership m = mock(Membership.class);
    when(m.getProgramId()).thenReturn(programId);
    when(membershipRepository.findById(any(), any())).thenReturn(Optional.of(m));
    when(managersEnabledPort.isManagersEnabled(any())).thenReturn(false);

    assertThatThrownBy(() -> service.execute(new ActivateMembershipCommand(
            tenantId, membershipId, actorId, "MANAGER", programId)))
            .isInstanceOf(IllegalStateException.class); // or ManagerRoleDisabledException
    verify(membershipRepository, never()).save(any());
}

@Test
void adminActivationUnaffectedWhenManagersDisabled() {
    Membership m = mock(Membership.class);
    when(membershipRepository.findById(any(), any())).thenReturn(Optional.of(m));
    // ADMIN actor → flag not consulted / not blocking
    service.execute(new ActivateMembershipCommand(tenantId, membershipId, actorId, "ADMIN", null));
    verify(membershipRepository).save(m);
}
```

> Confirm the exact `ActivateMembershipCommand` constructor arg order (`tenantId, membershipId, actorId, actorRole, managerProgramId`) from the DTO; adjust if different.

- [ ] **Step 2: Run to verify failure** — `cd api && ./mvnw test -Dtest=ActivateMembershipServiceTest` → FAIL.

- [ ] **Step 3: Guard `ActivateMembershipService`**

Inject `ManagersEnabledPort`. In `execute(...)`, where the MANAGER scope check already runs:
```java
if ("MANAGER".equals(command.actorRole())) {
    if (!managersEnabledPort.isManagersEnabled(command.tenantId())) {
        throw new IllegalStateException(
                "Manager activation is unavailable: the manager role is disabled for this tenant");
    }
    if (command.managerProgramId() != null
            && !command.managerProgramId().equals(membership.getProgramId())) {
        throw new ManagerProgramMismatchException(/* existing message */);
    }
}
```

- [ ] **Step 4: Run to verify pass** — PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/main/java/com/klasio/membership/application/service/ActivateMembershipService.java api/src/test/java/com/klasio/membership/application/service/ActivateMembershipServiceTest.java
git commit -m "feat(membership): block manager-actor activation when manager role disabled (RF-38)"
```

---

## Task 15: Backend regression sweep

- [ ] **Step 1: Run the full backend suite**

Run: `cd api && ./mvnw test`
Expected: BUILD SUCCESS. Fix any call sites broken by the `TenantDetail` / `reconstitute` / `ProgramPlan` signature changes.

- [ ] **Step 2: Commit any fixups**

```bash
git add -A && git commit -m "test(rf38): fix call sites after manager-enablement changes"
```

---

# Phase D — Frontend

## Task 16: Expose flag to the client + `useManagersEnabled` hook

**Files:**
- Verify: `web/src/app/api/me/tenant/route.ts` forwards the full backend JSON (it should already passthrough; if it reshapes, add `managersEnabled`).
- Create: `web/src/hooks/useManagersEnabled.ts`
- Test: `web/src/hooks/__tests__/useManagersEnabled.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
import { renderHook, waitFor } from "@testing-library/react";
import { useManagersEnabled } from "@/hooks/useManagersEnabled";

beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ managersEnabled: false }),
  }) as unknown as typeof fetch;
});

test("returns flag from /api/me/tenant", async () => {
  const { result } = renderHook(() => useManagersEnabled());
  await waitFor(() => expect(result.current).toBe(false));
});

test("defaults to true on fetch failure", async () => {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false });
  const { result } = renderHook(() => useManagersEnabled());
  // default true while/after failure → managers shown (safe default)
  await waitFor(() => expect(result.current).toBe(true));
});
```

- [ ] **Step 2: Run to verify failure** — `cd web && npm test -- useManagersEnabled` → FAIL (module missing).

- [ ] **Step 3: Implement the hook**

```tsx
"use client";
import { useEffect, useState } from "react";

/**
 * Reads the current tenant's `managersEnabled` flag from /api/me/tenant.
 * Defaults to `true` (manager layer shown) while loading or on failure,
 * so manager surfaces never flash-hide for tenants that do use managers.
 * SUPERADMIN has no tenant context → /me/tenant 4xx → returns true (correct,
 * since the superadmin manages all tenants and is never gated).
 */
export function useManagersEnabled(): boolean {
  const [enabled, setEnabled] = useState<boolean>(true);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/me/tenant", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { managersEnabled?: boolean } | null) => {
        if (!cancelled && typeof data?.managersEnabled === "boolean") {
          setEnabled(data.managersEnabled);
        }
      })
      .catch(() => {/* keep default true */});
    return () => { cancelled = true; };
  }, []);
  return enabled;
}
```

- [ ] **Step 4: Run to verify pass** — PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/hooks/useManagersEnabled.ts web/src/hooks/__tests__/useManagersEnabled.test.tsx web/src/app/api/me/tenant/route.ts
git commit -m "feat(web): add useManagersEnabled hook reading tenant flag (RF-38)"
```

---

## Task 17: Hide Managers nav for ADMIN when disabled

**Files:**
- Modify: `web/src/components/layout/Sidebar.tsx`
- Test: `web/src/components/layout/__tests__/Sidebar.test.tsx` (create if absent)

- [ ] **Step 1: Write the failing test**

Render `Sidebar` with an ADMIN user and `useManagersEnabled` mocked to `false`; assert the "Managers" link is absent. Then mock `true` and assert it is present. (Mock `@/hooks/useManagersEnabled`, `@/hooks/useAuth`, `@/hooks/useSidebarIdentity`, `@/hooks/usePaymentProofs` as the existing test setup does, or follow `useSidebarIdentity.test.ts` patterns.)

- [ ] **Step 2: Run to verify failure** — `cd web && npm test -- Sidebar` → FAIL.

- [ ] **Step 3: Filter the nav**

In `Sidebar()`:
```tsx
const managersEnabled = useManagersEnabled();
// after computing navItems:
const visibleNavItems =
  managersEnabled || primaryUserRole === "SUPERADMIN"
    ? navItems
    : navItems.filter((i) => i.href !== "/managers");
```
Pass `visibleNavItems` to both `<NavLinks .../>` usages (desktop + mobile drawer) instead of `navItems`. SUPERADMIN keeps `/managers` (cross-tenant view).

- [ ] **Step 4: Run to verify pass** — PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/layout/Sidebar.tsx web/src/components/layout/__tests__/Sidebar.test.tsx
git commit -m "feat(web): hide managers nav for admin when manager role disabled (RF-38)"
```

---

## Task 18: Plan form — manager optional when disabled

**Files:**
- Modify: `web/src/components/programs/ProgramPlanForm.tsx`
- Test: `web/src/components/programs/__tests__/ProgramPlanForm.test.tsx` (create if absent)

- [ ] **Step 1: Write the failing test**

Render `ProgramPlanForm` with `useManagersEnabled` mocked `false`; assert the manager `<select>`/field is not required (no required marker / submit succeeds with no manager). With `true`, assert the manager field is required (submit blocked / marked required). Match the assertion to how the form currently signals required (label asterisk, `required` attr, or validation message).

- [ ] **Step 2: Run to verify failure** — `cd web && npm test -- ProgramPlanForm` → FAIL.

- [ ] **Step 3: Make the manager field conditional**

In `ProgramPlanForm`:
```tsx
const managersEnabled = useManagersEnabled();
```
- When `!managersEnabled`: hide the manager selector (or render it optional with a "— none —" option) and do **not** include managerId in client-side required validation; submit `managerId: null`.
- When `managersEnabled`: keep current required behavior.

- [ ] **Step 4: Run to verify pass** — PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/programs/ProgramPlanForm.tsx web/src/components/programs/__tests__/ProgramPlanForm.test.tsx
git commit -m "feat(web): make plan manager optional when manager role disabled (RF-38)"
```

---

## Task 19: Proof review — hide delegation when disabled

**Files:**
- Modify: `web/src/components/payment-proofs/ProofReviewModal.tsx`
- Test: `web/src/components/payment-proofs/__tests__/ProofReviewModal.test.tsx` (create if absent)

- [ ] **Step 1: Write the failing test**

Render `ProofReviewModal` with `useManagersEnabled` mocked `false`; assert the "delegate to manager" control is absent and approval submits with `activateDirectly: true`. With `true`, assert the delegate option is present.

- [ ] **Step 2: Run to verify failure** — `cd web && npm test -- ProofReviewModal` → FAIL.

- [ ] **Step 3: Gate the delegate control**

In `ProofReviewModal`:
```tsx
const managersEnabled = useManagersEnabled();
```
- When `!managersEnabled`: do not render the delegate toggle; force `activateDirectly = true` in the approve payload.
- When `managersEnabled`: unchanged.

- [ ] **Step 4: Run to verify pass** — PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/payment-proofs/ProofReviewModal.tsx web/src/components/payment-proofs/__tests__/ProofReviewModal.test.tsx
git commit -m "feat(web): hide manager delegation in proof review when disabled (RF-38)"
```

---

## Task 20: Superadmin — create checkbox + detail toggle

**Files:**
- Modify: `web/src/hooks/useTenants.ts` (add `setManagersEnabled(slug, enabled)`)
- Modify: `web/src/components/tenants/TenantForm.tsx` (create checkbox, default checked → submit `managersEnabled`)
- Modify: `web/src/components/tenants/TenantDetail.tsx` (toggle + 409 counts message)
- Test: `web/src/components/tenants/__tests__/TenantDetail.test.tsx`, `web/src/hooks/__tests__/useTenants.test.ts` (extend or create)

- [ ] **Step 1: Write the failing tests**

- `useTenants.setManagersEnabled` calls `PATCH /api/v1/tenants/{slug}/managers-enabled` (proxied) with `{ enabled }` and returns the updated tenant; on 409 surfaces the `blockers` payload.
- `TenantDetail` renders a toggle reflecting `managersEnabled`; toggling off when the API returns 409 renders a message containing the three counts (e.g. "2", "1", "3").
- `TenantForm` includes a checked-by-default "Enable managers" checkbox and includes `managersEnabled` in the submitted form data.

- [ ] **Step 2: Run to verify failure** — `cd web && npm test -- TenantDetail useTenants TenantForm` → FAIL.

- [ ] **Step 3: Add the proxy route**

Create `web/src/app/api/tenants/[slug]/managers-enabled/route.ts` mirroring the existing tenant proxy routes (forward cookies, `PATCH`, JSON body, return upstream status + body so the 409 reaches the client).

- [ ] **Step 4: Implement `useTenants.setManagersEnabled`**

```ts
async function setManagersEnabled(slug: string, enabled: boolean) {
  const res = await fetch(`/api/tenants/${slug}/managers-enabled`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // data?.blockers = { activeManagers, plansWithManager, pendingActivationMemberships }
    throw Object.assign(new Error(data?.message ?? "Request failed"), {
      status: res.status, blockers: data?.blockers,
    });
  }
  return data;
}
```

- [ ] **Step 5: Wire `TenantForm` checkbox + `TenantDetail` toggle**

- `TenantForm`: add a controlled checkbox `managersEnabled` (default `true`); append it to the multipart/form submission so the create endpoint receives it.
- `TenantDetail`: render a toggle bound to the tenant's `managersEnabled`; on change call `setManagersEnabled`; catch the 409 error and render the counts message via i18n (Task 21 keys).

- [ ] **Step 6: Run to verify pass** — PASS.

- [ ] **Step 7: Commit**

```bash
git add web/src/hooks/useTenants.ts web/src/components/tenants web/src/app/api/tenants web/src/components/tenants/__tests__ web/src/hooks/__tests__/useTenants.test.ts
git commit -m "feat(web): superadmin manager-enablement checkbox and toggle (RF-38)"
```

---

## Task 21: i18n keys

**Files:**
- Modify: `web/messages/en.json`, `web/messages/es.json`

- [ ] **Step 1: Add keys (English source, Spanish translation)**

Add under the relevant namespaces (tenants, plans, paymentProofs) keys such as:
- `tenants.managersEnabledLabel` → "Enable manager role" / "Habilitar rol de gerente"
- `tenants.managersEnabledHelp` → short explanation.
- `tenants.disableBlocked` → "Can't disable managers: {managers} manager(s), {plans} plan(s), {pending} membership(s) awaiting activation. Reassign these to the admin first." / Spanish equivalent.
- `plans.managerOptional` / `paymentProofs.delegationUnavailable` as needed by Tasks 18–20.

> Per the established next-intl pattern both bundles must carry every key. Keep `en.json` as the source of truth.

- [ ] **Step 2: Run frontend suite** — `cd web && npm test` → PASS (no missing-key errors).

- [ ] **Step 3: Commit**

```bash
git add web/messages/en.json web/messages/es.json
git commit -m "feat(web): add RF-38 manager-enablement i18n keys (RF-38)"
```

---

# Phase E — Verification & docs

## Task 22: Full verification

- [ ] **Step 1: Backend** — `cd api && ./mvnw test` → BUILD SUCCESS.
- [ ] **Step 2: Frontend** — `cd web && npm test` → all green; `cd web && npm run build` → builds clean.
- [ ] **Step 3: Manual smoke (optional, via the run/verify skill):** create a tenant with managers disabled → confirm no Managers nav, plan form manager optional, proof review has no delegate; toggle enable as superadmin → surfaces return; attempt disable on a tenant with a manager → 409 with counts.

## Task 23: Update requirements + project docs (completion workflow)

**Files:**
- Modify: `functional-requirements.md` (mark RF-38 ✅ with a one-line note)
- Modify: `CLAUDE.md` (add RF-38 to the Implemented Features table / Recent Changes)

- [ ] **Step 1: Mark RF-38 ✅** in `functional-requirements.md` with a short implementation note (flag, toggle endpoint, blocker 409, guards, audit).
- [ ] **Step 2: Add an entry** to `CLAUDE.md` "Implemented Features" / "Recent Changes" summarizing the module touch points and migrations V072/V073.
- [ ] **Step 3: Commit**

```bash
git add functional-requirements.md CLAUDE.md
git commit -m "docs: mark RF-38 manager role enablement complete"
```

> Merge to `main` (`git merge --no-ff`) and branch rename to `merged/feature/038-manager-role-enablement` follow the project Feature Completion Workflow — do these only after the user approves the finished branch.

---

## Self-Review Notes (author checklist — already applied)

- **Spec coverage:** AC1 flag+default (T1–T3,T5); AC2 superadmin-only/403 (T9, security path); AC3a hide/reject manager assign+create (T12,T17); AC3b plan manager optional (T11,T18); AC3c delegation hidden/blocked (T13,T19); AC3d manager nav/dashboard/endpoints (T14,T17 + no-manager invariant); AC4 disable blocked with descriptive counts (T6–T9,T20); AC5 enable unconstrained (T8); AC6 tenant-scoped + audit (T4, tenant-scoped queries). Create-time set (T5).
- **Type consistency:** `isManagersEnabled()`, `enableManagers/disableManagers(UUID)`, `ManagersEnabledPort.isManagersEnabled(UUID)`, `SetManagersEnabledCommand(slug, enabled, actorId)`, `ManagersInUseException(active, plans, pending)` used consistently across tasks.
- **Known follow-ups to confirm during implementation (verify, don't assume):** exact global `@RestControllerAdvice` shape (T9), `ActivateMembershipCommand` arg order (T14), existing required-field signaling in `ProgramPlanForm`/`ProofReviewModal` (T18–T19), and the `/api/me/tenant` proxy passthrough shape (T16).
