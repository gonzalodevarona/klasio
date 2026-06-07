import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import TenantDetail from "../TenantDetail";
import type { TenantDetail as TenantDetailType } from "@/lib/types/tenant";

// ---------------------------------------------------------------------------
// next-intl — return the key as the translation so we can find labels
// ---------------------------------------------------------------------------
jest.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

// ---------------------------------------------------------------------------
// next/image — render a plain <img>
// ---------------------------------------------------------------------------
jest.mock("next/image", () => {
  const Img = (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img {...props} alt={props.alt ?? ""} />
  );
  Img.displayName = "Image";
  return Img;
});

// ---------------------------------------------------------------------------
// setManagersEnabled — controlled spy
// ---------------------------------------------------------------------------
const setManagersEnabledMock = jest.fn();
jest.mock("@/hooks/useTenants", () => ({
  setManagersEnabled: (...args: unknown[]) => setManagersEnabledMock(...args),
}));

// ---------------------------------------------------------------------------
// api — we don't test deactivate in this suite
// ---------------------------------------------------------------------------
jest.mock("@/lib/api", () => ({
  api: { post: jest.fn() },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, _code: string, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildTenant(overrides: Partial<TenantDetailType> = {}): TenantDetailType {
  return {
    id: "tenant-1",
    slug: "my-league",
    name: "My League",
    discipline: "Tennis",
    status: "ACTIVE",
    language: "en",
    timezone: "America/Bogota",
    logoUrl: null,
    contactEmail: "contact@myleague.com",
    contactPhone: "3001234567",
    contactPhoneIndicator: "57",
    contactStreet: "Calle 50 #12-34",
    contactCity: "Medellín",
    contactState: "Antioquia",
    contactCountry: "Colombia",
    createdAt: "2026-01-01T00:00:00Z",
    createdBy: "admin@klasio.com",
    deactivatedAt: null,
    deactivatedBy: null,
    managersEnabled: true,
    ...overrides,
  };
}

afterEach(() => {
  jest.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TenantDetail — manager role toggle", () => {
  it("renders toggle reflecting managersEnabled=true", () => {
    render(<TenantDetail tenant={buildTenant({ managersEnabled: true })} />);

    const toggle = screen.getByRole("switch", { name: /enable manager role/i });
    expect(toggle).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  it("renders toggle reflecting managersEnabled=false", () => {
    render(<TenantDetail tenant={buildTenant({ managersEnabled: false })} />);

    const toggle = screen.getByRole("switch", { name: /enable manager role/i });
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("calls setManagersEnabled with the new value when toggling off", async () => {
    setManagersEnabledMock.mockResolvedValue({ managersEnabled: false });

    render(<TenantDetail tenant={buildTenant({ managersEnabled: true })} />);

    const toggle = screen.getByRole("switch", { name: /enable manager role/i });
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(setManagersEnabledMock).toHaveBeenCalledWith("my-league", false);
    });
  });

  it("optimistically flips the toggle on success", async () => {
    setManagersEnabledMock.mockResolvedValue({ managersEnabled: false });

    render(<TenantDetail tenant={buildTenant({ managersEnabled: true })} />);

    const toggle = screen.getByRole("switch", { name: /enable manager role/i });
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(toggle).toHaveAttribute("aria-checked", "false");
    });
  });

  it("displays the 409 blockers message when disabling fails with conflict", async () => {
    const err = Object.assign(new Error("Conflict"), {
      status: 409,
      blockers: { activeManagers: 2, plansWithManager: 3, pending: 1 },
    });
    setManagersEnabledMock.mockRejectedValue(err);

    render(<TenantDetail tenant={buildTenant({ managersEnabled: true })} />);

    const toggle = screen.getByRole("switch", { name: /enable manager role/i });
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(
        screen.getByTestId("managers-error")
      ).toHaveTextContent(
        "Can't disable managers: 2 manager(s), 3 plan(s), 1 membership(s) awaiting activation. Reassign these to the admin first."
      );
    });
  });

  it("does not flip the toggle state on 409 error", async () => {
    const err = Object.assign(new Error("Conflict"), {
      status: 409,
      blockers: { activeManagers: 1, plansWithManager: 1, pending: 0 },
    });
    setManagersEnabledMock.mockRejectedValue(err);

    render(<TenantDetail tenant={buildTenant({ managersEnabled: true })} />);

    const toggle = screen.getByRole("switch", { name: /enable manager role/i });
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(screen.getByTestId("managers-error")).toBeInTheDocument();
    });

    // Toggle should remain in original enabled state
    expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  it("displays a generic error message on non-409 failure", async () => {
    const err = Object.assign(new Error("Server error"), { status: 500 });
    setManagersEnabledMock.mockRejectedValue(err);

    render(<TenantDetail tenant={buildTenant({ managersEnabled: true })} />);

    const toggle = screen.getByRole("switch", { name: /enable manager role/i });
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(screen.getByTestId("managers-error")).toHaveTextContent(
        "Server error"
      );
    });
  });
});
