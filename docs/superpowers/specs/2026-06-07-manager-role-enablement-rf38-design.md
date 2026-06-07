# RF-38 — Tenant: Manager Role Enablement (Design Spec)

**Date:** 2026-06-07
**Branch:** `feature/038-manager-role-enablement` (off `main`)
**Requirement:** RF-38 (P1) — Tenant – Manager Role Enablement
**Status:** Approved design, pending implementation

---

## 1. Problem & Goal

Some sports leagues run with a single administrator who personally handles everything a
manager would otherwise do. Today the Manager role is mandatory plumbing: program plans
require an assigned manager, payment validation offers manager delegation, and the role
clutters every assignment surface. RF-38 makes the **entire manager layer toggleable per
tenant**.

A superadmin (and **only** a superadmin) can enable or disable the Manager role for a
tenant via a `managersEnabled` boolean flag. Because admin-and-above already hold every
manager permission, disabling never removes operational capability — it only removes the
manager *layer* (the role, its navigation, its dashboard, and the delegation step).

### Success criteria (from the RF acceptance criteria)

1. Every tenant has a `managersEnabled` flag, **default `true`** (preserves current behavior),
   set at creation (RF-05) and toggleable at any time.
2. Only the superadmin can change it. The control is absent from all admin-facing UIs; any
   non-superadmin call is rejected server-side with **HTTP 403**.
3. When `managersEnabled = false`:
   - (a) Manager role hidden from all role-assignment surfaces; admin can no longer
     create/assign managers (only Professor assignment remains).
   - (b) Program-plan "assigned manager" becomes optional; plan create/edit no longer
     requires one.
   - (c) "Delegate activation to the manager" option in payment validation is hidden; every
     activation is performed directly by the admin.
   - (d) Manager-only navigation, the manager dashboard (RF-30), and manager-scoped
     endpoints are inaccessible within that tenant.
4. **Disabling is blocked** while the tenant still has any active manager user, any plan with
   an assigned manager, or any membership in `PENDING_MANAGER_ACTIVATION`. The system
   returns a descriptive error so the superadmin can reassign those duties first.
5. **Re-enabling is always allowed and unconstrained**, restoring the role, navigation, and
   assignment options.
6. The flag is strictly tenant-scoped (no cross-tenant leakage). Every change is written to
   the immutable audit log (actor = superadmin, previous value, new value, timestamp).

### Resolved design decisions

| Decision | Choice |
|---|---|
| Superadmin control surface | Checkbox in create-tenant form (default checked) **and** a toggle on the tenant detail page |
| Blocked-disable error detail | **Counts only** per category (no named lists) |
| Cross-module flag read | **Single shared** `ManagersEnabledPort` (one adapter in tenant infra) |
| Manager-endpoint lockdown | **Explicit flag guard** (belt-and-suspenders, even though no MANAGER user can exist when disabled) |
| i18n | Follow existing next-intl pattern: English source in `en.json`, Spanish in `es.json` |

---

## 2. Architecture

Chosen approach: **flag owned by the tenant module, a single shared read port, per-module
guards.** Each module enforces its own manager rule where that logic already lives. This
matches the existing hexagonal precedent (`TenantResolverPort`: consumer-side port, adapter
reaching into the tenant repository) and the locked decisions.

Rejected alternatives:
- A central `ManagerPolicyService` god-object in the tenant module — over-centralizes
  unrelated rules and couples every module to tenant.
- Denormalizing the flag into each module via events — over-engineered for one boolean.

### Two port directions (do not conflate)

- **Flag read (outbound from consumers → tenant):** one shared `ManagersEnabledPort`. Used
  by auth/program/membership guards to ask "is the manager layer on for this tenant?".
- **Blocker counts (outbound from tenant → other modules):** three small count ports owned
  by the tenant module, implemented by adapters inside auth/program/membership. Used only by
  the disable path to compute blockers.

---

## 3. Data Model (Flyway)

All `ALTER` statements run as `klasio_app`; confirm table ownership before applying (per the
project's Flyway Ownership Rule).

**V072 — tenant flag + optional plan manager**
```sql
-- RF-38: per-tenant manager-role enablement. Default TRUE preserves current behavior.
ALTER TABLE tenants ADD COLUMN managers_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Manager becomes optional on a plan when the tenant has the manager layer disabled.
ALTER TABLE program_plans ALTER COLUMN manager_id DROP NOT NULL;
```

**V073 — audit action types**
```sql
-- Extend the audit_log action_type check constraint with the two RF-38 events.
ALTER TABLE audit_log DROP CONSTRAINT chk_audit_action_type;
ALTER TABLE audit_log ADD CONSTRAINT chk_audit_action_type CHECK (action_type IN (
    -- ... existing values ...
    'TENANT_MANAGERS_ENABLED',
    'TENANT_MANAGERS_DISABLED'
));
```
> Implementation note: copy the full existing IN-list from the most recent constraint
> migration and append the two new values (the constraint is redefined wholesale, as in
> prior migrations such as V045/V068).

---

## 4. Backend — Tenant Module

### 4.1 Domain (pure, zero Spring)

`Tenant` aggregate (`com.klasio.tenant.domain.model.Tenant`):
- Add field `private boolean managersEnabled;`.
- `create(...)` gains a `managersEnabled` parameter (callers pass `true` by default).
- `reconstitute(...)` gains the field.
- New transitions:
  - `enableManagers(UUID actorId)` — if already enabled, no-op (no event). Else set `true`,
    emit `TenantManagersEnabled(tenantId, actorId, previous=false, newValue=true, now)`.
  - `disableManagers(UUID actorId)` — if already disabled, no-op. Else set `false`, emit
    `TenantManagersDisabled(tenantId, actorId, previous=true, newValue=false, now)`.
- The domain performs **no** blocker queries (it is pure and cannot reach other modules).
  Blocker validation happens in the application service before `disableManagers(...)` is
  called.
- Add getter `isManagersEnabled()`.

New domain events (`com.klasio.tenant.domain.event`):
- `TenantManagersEnabled(UUID tenantId, UUID actorId, boolean previousValue, boolean newValue, Instant occurredAt)`
- `TenantManagersDisabled(UUID tenantId, UUID actorId, boolean previousValue, boolean newValue, Instant occurredAt)`

### 4.2 Application

**Outbound blocker ports** (`com.klasio.tenant.application.port`):
```java
public interface ActiveManagerCountPort {
    long countActiveManagers(UUID tenantId);
}
public interface PlansWithManagerCountPort {
    long countPlansWithManager(UUID tenantId);
}
public interface PendingManagerActivationCountPort {
    long countPendingManagerActivation(UUID tenantId);
}
```

**Use case** `SetManagersEnabledUseCase` + `SetManagersEnabledService`:
- Input: tenant slug (or id), `enabled` boolean, `actorId`.
- Load tenant; if `enabled == tenant.isManagersEnabled()`, return unchanged (idempotent).
- If **disabling**: query the three count ports.
  - If any count > 0, throw `ManagersInUseException` carrying the three counts.
  - Else `tenant.disableManagers(actorId)`.
- If **enabling**: `tenant.enableManagers(actorId)` (unconstrained).
- Save tenant; publish domain events.

**Exception → HTTP mapping:** `ManagersInUseException` → **409 Conflict** with body:
```json
{
  "error": "MANAGERS_IN_USE",
  "message": "Cannot disable managers while the tenant has active managers, plans with an assigned manager, or memberships awaiting manager activation.",
  "blockers": {
    "activeManagers": 2,
    "plansWithManager": 1,
    "pendingActivationMemberships": 3
  }
}
```

### 4.3 Blocker adapters (in the owning modules)

- `auth` → `ActiveManagerCountPort` adapter: count users with role `MANAGER` and status
  `ACTIVE` for the tenant.
- `program` → `PlansWithManagerCountPort` adapter: count `program_plans` where
  `manager_id IS NOT NULL` for the tenant.
- `membership` → `PendingManagerActivationCountPort` adapter: count memberships with status
  `PENDING_MANAGER_ACTIVATION` for the tenant.

---

## 5. Backend — Shared Read Port & Guards

**Shared port** `ManagersEnabledPort` (shared port package, e.g.
`com.klasio.shared.application.port` or a tenant-exported port — follow the existing
cross-module port convention):
```java
public interface ManagersEnabledPort {
    boolean isManagersEnabled(UUID tenantId);
}
```
One adapter `ManagersEnabledAdapter` in `com.klasio.tenant.infrastructure.adapter` reads the
tenant repository. No caching initially (the flag is read on low-frequency write paths;
add Caffeine + `TenantCacheEviction` only if profiling shows a hot path — YAGNI).

**Guards (each rejects only when the layer is disabled):**

| Location | Rule when `managersEnabled = false` | Failure |
|---|---|---|
| `AssignRoleService` | Reject assigning role `MANAGER` | 422 |
| `CreateManagerService` | Reject creating a manager | 422 |
| `CreateProgramPlanService` | `managerId` optional (null allowed) | — |
| `UpdateProgramPlanService` | `managerId` optional (null allowed) | — |
| `ApproveProofService` | `activateDirectly=false` (delegate) rejected; direct only | 422 |
| Manager-scoped endpoints (incl. manager dashboard RF-30) | Reject access | 403 |

**Conditional plan-manager rule** (the one place validation moves layers):
- `ProgramPlan` domain currently does `Objects.requireNonNull(managerId)` in both
  `create(...)` and `update(...)`. Relax the domain to **accept a null `managerId`**.
- The *required-when-enabled* check moves to `CreateProgramPlanService` /
  `UpdateProgramPlanService`: if `managersEnabled && managerId == null` → reject (422);
  if `!managersEnabled` → null is allowed.
- `program_plans.manager_id` becomes nullable (V072). JPA entity field stays a `UUID`
  (already nullable as an object).

---

## 6. Backend — API

| Method & path | Role | Notes |
|---|---|---|
| `PATCH /api/v1/tenants/{slug}/managers-enabled` | SUPERADMIN | Body `{ "enabled": boolean }`. Path already matched by `/api/v1/tenants/**` → `hasRole("SUPERADMIN")`, so non-superadmin → 403 for free. Returns updated `TenantDetail`; 409 + counts on blocked disable. |
| `POST /api/v1/tenants` (existing) | SUPERADMIN | Add `managersEnabled` request param (default `true`) → `CreateTenantCommand` → `Tenant.create`. |
| `GET /api/v1/me/tenant` (existing) | ADMIN/MANAGER/PROFESSOR/STUDENT | Add `managersEnabled` to `TenantInfoResponse` so the admin UI adapts. |
| `GET /api/v1/tenants/{slug}` (existing) | SUPERADMIN | `TenantDetail` exposes `managersEnabled`. |

---

## 7. Backend — Audit

- `AuditEventListener` gains `@EventListener onTenantManagersEnabled(...)` and
  `onTenantManagersDisabled(...)`, following the existing `onTenantCreated` /
  `onTenantDeactivated` pattern.
- Each writes an audit_log row: `action_type` = `TENANT_MANAGERS_ENABLED` /
  `TENANT_MANAGERS_DISABLED`, `entity_type` = `TENANT`, `entity_id` = tenantId,
  `actor_id` = event.actorId (superadmin), metadata = `{ previousValue, newValue }`,
  timestamp = event.occurredAt. Tenant-scoped.

---

## 8. Frontend

- **Tenant flag exposure:** the `/me/tenant` consumer (hook/context) exposes
  `managersEnabled`; admin-facing surfaces read it.
- **`Sidebar.tsx`:** ADMIN nav hides the `/managers` item when the layer is disabled.
  SUPERADMIN nav is unaffected (cross-tenant view).
- **Role-assignment surfaces:** hide the MANAGER option and the "create manager" entry point
  when disabled (only Professor assignment remains).
- **`ProofReviewModal`:** hide the "delegate activation to manager" toggle when disabled →
  direct activation only.
- **`PlanForm`:** the manager field is optional (hidden or non-required) when disabled.
- **Superadmin tenant pages:**
  - Create-tenant form: `managersEnabled` checkbox, default checked.
  - Tenant detail page: a `managersEnabled` toggle. On a blocked disable (409), surface the
    counts message, e.g. *"Can't disable managers: 2 managers, 1 plan, 3 memberships awaiting
    activation — reassign these to the admin first."*
- **i18n:** add keys to `en.json` (English source) and `es.json` (Spanish) per the existing
  next-intl pattern.

---

## 9. Testing (TDD — tests first)

**Domain (`Tenant`)**
- `create(...)` defaults `managersEnabled = true`.
- `enableManagers` / `disableManagers` flip state and emit the correct event with
  previous/new values; idempotent no-op when unchanged.

**Application (`SetManagersEnabledService`)**
- Disable blocked by active managers (count > 0) → `ManagersInUseException` with that count.
- Disable blocked by plans with manager → exception with that count.
- Disable blocked by `PENDING_MANAGER_ACTIVATION` memberships → exception with that count.
- Disable blocked by a combination → all counts reported.
- Disable success when all counts are zero → event published, flag persisted.
- Enable is always allowed (even with managers present).
- Idempotent: setting the current value is a no-op (no event).

**Guards**
- `AssignRoleService` / `CreateManagerService` reject MANAGER when disabled (422); allowed
  when enabled.
- `CreateProgramPlanService` / `UpdateProgramPlanService`: manager required when enabled
  (null → 422), optional when disabled (null accepted).
- `ApproveProofService`: delegate (`activateDirectly=false`) rejected when disabled (422);
  direct activation works.
- Manager-scoped endpoint returns 403 when disabled.

**Web layer**
- `PATCH .../managers-enabled` as non-superadmin → 403.
- Blocked disable → 409 with the counts-only body shape.
- `GET /me/tenant` includes `managersEnabled`.

**Frontend**
- Sidebar hides `/managers` for ADMIN when disabled; shows it when enabled.
- `PlanForm` manager field optional when disabled.
- `ProofReviewModal` hides delegate option when disabled.
- Superadmin toggle calls the endpoint; blocked disable renders the counts message.

---

## 10. Out of Scope

- Building out the RF-30 manager dashboard itself (still P1/partial); RF-38 only gates its
  accessibility.
- A generalized tenant feature-flag framework. RF-40's `selfRegistrationEnabled` is a
  separate requirement; `managersEnabled` stays a dedicated column for now.
- Migrating or auto-cleaning existing managers/plans/memberships on disable — by design the
  superadmin must reassign first (the disable is blocked, not destructive).
