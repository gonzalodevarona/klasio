"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import {
  TenantDetail,
  TenantListResponse,
  TenantStatus,
  TenantSummary,
} from "@/lib/types/tenant";

export function useTenants(page = 0, size = 10, status?: TenantStatus) {
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTenants = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const statusParam = status ? `&status=${status}` : "";
      const data = await api.get<TenantListResponse>(
        `/tenants?page=${page}&size=${size}${statusParam}`
      );
      setTenants(data.content);
      setTotalPages(data.totalPages);
      setTotalElements(data.totalElements);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load tenants."
      );
    } finally {
      setLoading(false);
    }
  }, [page, size, status]);

  useEffect(() => {
    fetchTenants();
  }, [fetchTenants]);

  return { tenants, totalPages, totalElements, loading, error, refetch: fetchTenants };
}

export function useTenantDetail(slug: string) {
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTenant = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const data = await api.get<TenantDetail>(`/tenants/${slug}`);
      setTenant(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load tenant details."
      );
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    fetchTenant();
  }, [fetchTenant]);

  return { tenant, loading, error, refetch: fetchTenant };
}

interface ManagersEnabledBlockers {
  activeManagers: number;
  plansWithManager: number;
  pending: number;
}

interface ManagersEnabledError extends Error {
  status: number;
  blockers?: ManagersEnabledBlockers;
}

export async function setManagersEnabled(
  slug: string,
  enabled: boolean
): Promise<unknown> {
  const res = await fetch(`/api/tenants/${slug}/managers-enabled`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = Object.assign(
      new Error(data?.message ?? "Request failed"),
      {
        status: res.status,
        blockers: data?.blockers,
      }
    ) as ManagersEnabledError;
    throw err;
  }
  return data;
}
