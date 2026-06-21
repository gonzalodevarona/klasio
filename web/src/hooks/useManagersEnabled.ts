"use client";

import { useEffect, useState } from "react";

/**
 * Reads the `managersEnabled` flag for the current user's tenant by calling
 * GET /api/me/tenant (which already includes this field).
 *
 * Returns `true` (safe default) while the request is in-flight so that the
 * managers nav item is visible until we know it should be hidden — this avoids
 * a flash of missing content for tenants that have managers enabled (the common
 * case).
 *
 * Only meaningful for tenant-scoped roles (ADMIN, MANAGER, etc.).
 * SUPERADMIN callers should ignore the return value and always show the
 * managers link regardless.
 */
export function useManagersEnabled(): boolean {
  const [managersEnabled, setManagersEnabled] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/me/tenant", { credentials: "include" })
      .then(async (r) => {
        if (cancelled || !r.ok) return;
        const data = await r.json().catch(() => null);
        if (cancelled) return;
        if (data != null && typeof data.managersEnabled === "boolean") {
          setManagersEnabled(data.managersEnabled);
        }
      })
      .catch(() => {
        // Network failures degrade gracefully — keep the default (true) so the
        // link is not incorrectly hidden due to a transient fetch error.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return managersEnabled;
}
