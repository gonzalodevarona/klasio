import React from "react";
import { render, screen } from "@testing-library/react";
import Sidebar from "../Sidebar";

// ---------------------------------------------------------------------------
// next/navigation
// ---------------------------------------------------------------------------
jest.mock("next/navigation", () => ({
  usePathname: jest.fn(() => "/"),
}));

// ---------------------------------------------------------------------------
// next-intl — return the key as the translation so we can find nav labels
// ---------------------------------------------------------------------------
jest.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

// ---------------------------------------------------------------------------
// next/link — render a plain <a> so hrefs are visible in the DOM
// ---------------------------------------------------------------------------
jest.mock("next/link", () => {
  const Link = ({ href, children, ...rest }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  );
  Link.displayName = "Link";
  return Link;
});

// ---------------------------------------------------------------------------
// useAuth
// ---------------------------------------------------------------------------
const useAuthMock = jest.fn();
jest.mock("@/hooks/useAuth", () => ({
  useAuth: (...args: unknown[]) => useAuthMock(...args),
}));

// ---------------------------------------------------------------------------
// useSidebarIdentity
// ---------------------------------------------------------------------------
jest.mock("@/hooks/useSidebarIdentity", () => ({
  useSidebarIdentity: jest.fn(() => ({
    tenantName: "Test League",
    tenantLogoUrl: null,
    tenantFetchFailed: false,
    displayName: "Test User",
    identityDocumentType: "CC",
    identityNumber: "123",
  })),
}));

// ---------------------------------------------------------------------------
// usePendingProofsCount
// ---------------------------------------------------------------------------
jest.mock("@/hooks/usePaymentProofs", () => ({
  usePendingProofsCount: jest.fn(() => null),
}));

// ---------------------------------------------------------------------------
// NotificationBell — renders nothing in unit tests
// ---------------------------------------------------------------------------
jest.mock("@/components/notifications/NotificationBell", () => {
  const NB = () => null;
  NB.displayName = "NotificationBell";
  return NB;
});

// ---------------------------------------------------------------------------
// TenantBrand — renders nothing in unit tests
// ---------------------------------------------------------------------------
jest.mock("@/components/layout/TenantBrand", () => {
  const TB = () => null;
  TB.displayName = "TenantBrand";
  return TB;
});

// ---------------------------------------------------------------------------
// KLogo — renders nothing in unit tests
// ---------------------------------------------------------------------------
jest.mock("@/components/layout/KLogo", () => {
  const KL = () => null;
  KL.displayName = "KLogo";
  return KL;
});

// ---------------------------------------------------------------------------
// useManagersEnabled
// ---------------------------------------------------------------------------
const useManagersEnabledMock = jest.fn();
jest.mock("@/hooks/useManagersEnabled", () => ({
  useManagersEnabled: (...args: unknown[]) => useManagersEnabledMock(...args),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildAdminUser() {
  return { userId: "u1", roles: ["ADMIN"] as const, tenantId: "t1" };
}

function buildSuperadminUser() {
  return { userId: "u2", roles: ["SUPERADMIN"] as const, tenantId: null };
}

function setupAuth(user: ReturnType<typeof buildAdminUser> | ReturnType<typeof buildSuperadminUser>) {
  useAuthMock.mockReturnValue({
    user,
    loading: false,
    logout: jest.fn(),
    hasRole: (r: string) => user.roles.includes(r as never),
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Sidebar — managers nav item gating", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("hides the managers link for ADMIN when managers role is disabled", () => {
    setupAuth(buildAdminUser());
    useManagersEnabledMock.mockReturnValue(false);

    render(<Sidebar />);

    // The nav item label key resolved by useTranslations is "navManagers"
    expect(screen.queryByText("navManagers")).not.toBeInTheDocument();
  });

  it("shows the managers link for ADMIN when managers role is enabled", () => {
    setupAuth(buildAdminUser());
    useManagersEnabledMock.mockReturnValue(true);

    render(<Sidebar />);

    // Sidebar renders both desktop and mobile nav — queryAllByText to handle multiple occurrences
    const links = screen.queryAllByText("navManagers");
    expect(links.length).toBeGreaterThan(0);
  });

  it("always shows the managers link for SUPERADMIN even when managers role is disabled", () => {
    setupAuth(buildSuperadminUser());
    useManagersEnabledMock.mockReturnValue(false);

    render(<Sidebar />);

    const links = screen.queryAllByText("navManagers");
    expect(links.length).toBeGreaterThan(0);
  });
});
