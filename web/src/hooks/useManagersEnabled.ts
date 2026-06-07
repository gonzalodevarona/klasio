"use client";

import { useEffect, useState } from "react";

/**
 * Reads the current tenant's `managersEnabled` flag from /api/me/tenant.
 * Defaults to `true` (manager layer shown) while loading or on failure,
 * so manager surfaces never flash-hide for tenants that use managers.
 * SUPERADMIN has no tenant context → /me/tenant 4xx → returns true (correct:
 * superadmin manages all tenants and is never gated by this flag).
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
      .catch(() => {
        /* keep default true */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return enabled;
}
