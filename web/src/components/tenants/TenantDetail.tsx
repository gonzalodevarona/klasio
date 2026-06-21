"use client";

import { useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { TenantDetail as TenantDetailType } from "@/lib/types/tenant";
import { api, ApiError } from "@/lib/api";
import { setManagersEnabled } from "@/hooks/useTenants";
import TenantStatusBadge from "./TenantStatusBadge";

interface TenantDetailProps {
  tenant: TenantDetailType;
  onDeactivated?: () => void;
}

export default function TenantDetail({
  tenant,
  onDeactivated,
}: TenantDetailProps) {
  const t = useTranslations("tenants.detail");
  const tTenants = useTranslations("tenants");
  const tCommon = useTranslations("common");
  const [showConfirm, setShowConfirm] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [selfReg, setSelfReg] = useState(tenant.selfRegistrationEnabled);
  const [togglingReg, setTogglingReg] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [managersEnabled, setManagersEnabledState] = useState(
    tenant.managersEnabled
  );
  const [managersToggling, setManagersToggling] = useState(false);
  const [managersError, setManagersError] = useState<string | null>(null);

  async function handleToggleSelfReg() {
    setTogglingReg(true);
    setFeedback(null);
    const next = !selfReg;
    try {
      await api.patch(`/tenants/${tenant.id}/self-registration`, { enabled: next });
      setSelfReg(next);
      setFeedback({ type: "success", message: next ? t("selfRegEnabledSuccess") : t("selfRegDisabledSuccess") });
    } catch (err) {
      setFeedback({ type: "error", message: err instanceof ApiError ? err.message : t("selfRegError") });
    } finally {
      setTogglingReg(false);
    }
  }

  async function handleDeactivate() {
    setDeactivating(true);
    setFeedback(null);

    try {
      await api.post(`/tenants/${tenant.slug}/deactivate`);
      setFeedback({ type: "success", message: t("deactivateSuccess") });
      setShowConfirm(false);
      onDeactivated?.();
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : t("deactivateError");
      setFeedback({ type: "error", message });
    } finally {
      setDeactivating(false);
    }
  }

  function formatDate(dateString: string | null): string {
    if (!dateString) return "-";
    return new Date(dateString).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  async function handleManagersToggle() {
    const nextValue = !managersEnabled;
    setManagersToggling(true);
    setManagersError(null);

    try {
      await setManagersEnabled(tenant.slug, nextValue);
      setManagersEnabledState(nextValue);
    } catch (err: unknown) {
      if (
        err instanceof Error &&
        "status" in err &&
        (err as { status: number }).status === 409 &&
        "blockers" in err
      ) {
        const blockers = (
          err as {
            blockers: {
              activeManagers: number;
              plansWithManager: number;
              pending: number;
            };
          }
        ).blockers;
        setManagersError(
          tTenants("disableManagersBlocked", {
            activeManagers: blockers.activeManagers,
            plansWithManager: blockers.plansWithManager,
            pendingActivationMemberships: blockers.pending,
          })
        );
      } else {
        setManagersError(
          err instanceof Error ? err.message : "Failed to update manager role setting."
        );
      }
    } finally {
      setManagersToggling(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-md p-4 text-sm border ${
            feedback.type === "success"
              ? "bg-green-50 text-green-700 border-green-200"
              : "bg-red-50 text-red-700 border-red-200"
          }`}
          role="alert"
        >
          {feedback.message}
        </div>
      )}

      <div className="bg-white shadow rounded-lg overflow-hidden">
        <div className="px-6 py-5 border-b border-gray-200 flex items-center justify-between">
          <div className="flex items-center gap-4">
            {tenant.logoUrl && (
              <Image
                src={tenant.logoUrl}
                alt={`${tenant.name} logo`}
                width={48}
                height={48}
                className="h-12 w-12 rounded-full object-cover"
                unoptimized
              />
            )}
            <div>
              <h2 className="text-xl font-semibold text-gray-900">{tenant.name}</h2>
              <p className="text-sm text-gray-500 font-mono">{tenant.slug}</p>
            </div>
          </div>
          <TenantStatusBadge status={tenant.status} />
        </div>

        <div className="px-6 py-5">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            <div>
              <dt className="text-sm font-medium text-gray-500">{t("labelDiscipline")}</dt>
              <dd className="mt-1 text-sm text-gray-900">{tenant.discipline}</dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500">{t("labelLanguage")}</dt>
              <dd className="mt-1 text-sm text-gray-900">
                {tenant.language === "es" ? t("languageSpanish") : t("languageEnglish")}
              </dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500">{t("labelContactEmail")}</dt>
              <dd className="mt-1 text-sm text-gray-900">{tenant.contactEmail}</dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500">{t("labelContactPhone")}</dt>
              <dd className="mt-1 text-sm text-gray-900">
                +{tenant.contactPhoneIndicator} {tenant.contactPhone}
              </dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500">{t("labelAddress")}</dt>
              <dd className="mt-1 text-sm text-gray-900">
                {tenant.contactStreet}, {tenant.contactCity},{" "}
                {tenant.contactState}, {tenant.contactCountry}
              </dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500">{t("labelCreatedAt")}</dt>
              <dd className="mt-1 text-sm text-gray-900">{formatDate(tenant.createdAt)}</dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500">{t("labelCreatedBy")}</dt>
              <dd className="mt-1 text-sm text-gray-900">{tenant.createdBy}</dd>
            </div>

            {tenant.deactivatedAt && (
              <>
                <div>
                  <dt className="text-sm font-medium text-gray-500">{t("labelDeactivatedAt")}</dt>
                  <dd className="mt-1 text-sm text-gray-900">{formatDate(tenant.deactivatedAt)}</dd>
                </div>

                <div>
                  <dt className="text-sm font-medium text-gray-500">{t("labelDeactivatedBy")}</dt>
                  <dd className="mt-1 text-sm text-gray-900">{tenant.deactivatedBy ?? "-"}</dd>
                </div>
              </>
            )}
          </dl>
        </div>

        <div className="px-6 py-5 border-t border-gray-200">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-700">{tTenants("managersEnabledLabel")}</p>
              <p className="text-xs text-gray-500">
                {tTenants("managersEnabledHelp")}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={managersEnabled}
              aria-label="Enable manager role"
              disabled={managersToggling}
              onClick={handleManagersToggle}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                managersEnabled ? "bg-blue-600" : "bg-gray-200"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  managersEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
          {managersError && (
            <p
              className="mt-2 text-sm text-red-600"
              data-testid="managers-error"
            >
              {managersError}
            </p>
          )}
        </div>

        {tenant.status === "ACTIVE" && (
          <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 space-y-4">
            {/* Self-registration toggle */}
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-gray-700">{t("selfRegLabel")}</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {selfReg ? t("selfRegStatusEnabled") : t("selfRegStatusDisabled")}
                  {" · "}
                  <span className="font-mono text-gray-400">
                    {tenant.slug}.{process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost"}/register
                  </span>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(
                      `https://${tenant.slug}.${process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost"}/register`
                    )}
                    className="ml-2 text-blue-500 hover:underline text-xs"
                  >
                    {t("copyLink")}
                  </button>
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleSelfReg}
                disabled={togglingReg}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                  selfReg ? "bg-blue-600" : "bg-gray-300"
                }`}
                role="switch"
                aria-checked={selfReg}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${selfReg ? "translate-x-6" : "translate-x-1"}`} />
              </button>
            </div>
          </div>
        )}

        {tenant.status === "ACTIVE" && (
          <div className="px-6 py-4 border-t border-gray-200 bg-gray-50">
            {!showConfirm ? (
              <button
                type="button"
                onClick={() => setShowConfirm(true)}
                className="inline-flex items-center rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
              >
                {t("deactivateButton")}
              </button>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-gray-700">{t("deactivateConfirmText")}</p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={handleDeactivate}
                    disabled={deactivating}
                    className="inline-flex items-center rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {deactivating ? t("deactivating") : t("deactivateConfirm")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowConfirm(false)}
                    disabled={deactivating}
                    className="inline-flex items-center rounded-md bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm border border-gray-300 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {tCommon("cancel")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
