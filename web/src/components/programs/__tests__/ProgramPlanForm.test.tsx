import React from "react";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithIntl as render } from "../../../../__test-support__/renderWithIntl";
import ProgramPlanForm from "../ProgramPlanForm";

// ---------------------------------------------------------------------------
// next/navigation
// ---------------------------------------------------------------------------
const pushMock = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

// ---------------------------------------------------------------------------
// useManagers — return an empty list so the manager select renders
// ---------------------------------------------------------------------------
jest.mock("@/hooks/useManagers", () => ({
  useManagers: jest.fn(() => ({
    managers: [],
    totalPages: 0,
    totalElements: 0,
    loading: false,
    error: null,
    refetch: jest.fn(),
  })),
}));

// ---------------------------------------------------------------------------
// useManagersEnabled
// ---------------------------------------------------------------------------
const useManagersEnabledMock = jest.fn();
jest.mock("@/hooks/useManagersEnabled", () => ({
  useManagersEnabled: (...args: unknown[]) => useManagersEnabledMock(...args),
}));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const PROGRAM_ID = "program-123";
const TENANT_ID = "tenant-456";

describe("ProgramPlanForm — manager field gating", () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("when managersEnabled = false", () => {
    beforeEach(() => {
      useManagersEnabledMock.mockReturnValue(false);
    });

    it("does not render the manager select field", () => {
      render(<ProgramPlanForm programId={PROGRAM_ID} tenantId={TENANT_ID} />);

      expect(screen.queryByLabelText("Manager")).not.toBeInTheDocument();
    });

    it("allows form submission without a manager selected", async () => {
      render(<ProgramPlanForm programId={PROGRAM_ID} tenantId={TENANT_ID} />);

      fireEvent.change(screen.getByLabelText("Name"), {
        target: { value: "Test Plan" },
      });
      fireEvent.change(screen.getByLabelText("Cost (COP)"), {
        target: { value: "100" },
      });
      // Hours field appears for HOURS_BASED modality (default)
      fireEvent.change(screen.getByLabelText("Hours"), {
        target: { value: "4" },
      });

      fireEvent.click(screen.getByRole("button", { name: /create plan/i }));

      // The manager-required error must NOT appear when managers are disabled
      await waitFor(() => {
        expect(screen.queryByText("formPlanManagerError")).not.toBeInTheDocument();
      });
    });
  });

  describe("when managersEnabled = true", () => {
    beforeEach(() => {
      useManagersEnabledMock.mockReturnValue(true);
    });

    it("renders the manager select field", () => {
      render(<ProgramPlanForm programId={PROGRAM_ID} tenantId={TENANT_ID} />);

      expect(screen.getByLabelText("Manager")).toBeInTheDocument();
    });

    it("shows a manager-required error when submitting without selecting a manager", async () => {
      render(<ProgramPlanForm programId={PROGRAM_ID} tenantId={TENANT_ID} />);

      fireEvent.change(screen.getByLabelText("Name"), {
        target: { value: "Test Plan" },
      });
      fireEvent.change(screen.getByLabelText("Cost (COP)"), {
        target: { value: "100" },
      });
      fireEvent.change(screen.getByLabelText("Hours"), {
        target: { value: "4" },
      });

      // Use fireEvent.submit to bypass the browser's native HTML required validation
      // (jsdom does not enforce it uniformly, but fireEvent.submit always fires the handler)
      fireEvent.submit(screen.getByRole("button", { name: /create plan/i }).closest("form")!);

      // renderWithIntl provides real translations, so we assert on the translated text
      await waitFor(() => {
        expect(screen.getByText("Manager is required.")).toBeInTheDocument();
      });
    });
  });
});
