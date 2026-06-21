import { headers } from "next/headers";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { tenantSlugFromHost } from "@/lib/tenant/tenantSlugFromHost";
import SelfRegistration from "@/components/auth/SelfRegistration";

interface TenantPublicInfo {
  name: string;
  logoUrl: string | null;
}

async function fetchTenantPublicInfo(slug: string): Promise<TenantPublicInfo | null> {
  const backendUrl = process.env.BACKEND_URL ?? "http://localhost:8080/api/v1";
  try {
    const res = await fetch(`${backendUrl}/tenants/${encodeURIComponent(slug)}/public`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export default async function RegisterPage() {
  const t = await getTranslations("registerPage");
  const host = (await headers()).get("host");
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost";
  const slug = tenantSlugFromHost(host, rootDomain);

  const tenant = slug ? await fetchTenantPublicInfo(slug) : null;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-k-dark px-4 py-12">
      <div className="flex items-center gap-3 mb-8">
        <Image src="/logo.svg" alt="Klasio" width={48} height={48} />
        {tenant?.logoUrl && (
          <>
            <span className="text-k-muted text-lg font-light">·</span>
            <Image
              src={tenant.logoUrl}
              alt={tenant.name}
              width={48}
              height={48}
              className="rounded-full object-cover"
              unoptimized
            />
          </>
        )}
      </div>
      <div className="w-full max-w-2xl bg-k-surface rounded-k-xl shadow-k-modal p-10">
        {slug ? (
          <>
            <div className="text-center mb-6">
              <h1 className="text-[22px] font-extrabold tracking-[-0.02em] text-k-dark">{t("title")}</h1>
              <p className="mt-2 text-sm text-k-muted">
                {t("subtitle", { tenantName: tenant?.name ?? slug })}
              </p>
            </div>
            <SelfRegistration tenantSlug={slug} />
          </>
        ) : (
          <div className="text-center">
            <h1 className="text-[22px] font-extrabold text-k-dark">{t("noTenantTitle")}</h1>
            <p className="mt-2 text-sm text-k-muted">{t("noTenantBody")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
