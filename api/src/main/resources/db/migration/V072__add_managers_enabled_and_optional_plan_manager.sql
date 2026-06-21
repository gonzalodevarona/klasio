-- RF-38: per-tenant Manager-role enablement.
-- Default TRUE preserves current behavior for all existing tenants.
ALTER TABLE tenants ADD COLUMN managers_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- When the manager layer is disabled, a plan no longer requires an assigned manager.
ALTER TABLE program_plans ALTER COLUMN manager_id DROP NOT NULL;
