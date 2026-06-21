import React from "react";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithIntl as render } from "../../__test-support__/renderWithIntl";
import userEvent from "@testing-library/user-event";
import ProgramPlanForm from "@/components/programs/ProgramPlanForm";

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

// ---------------------------------------------------------------------------
// useManagers — always return an empty list so the select renders without data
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
// useManagersEnabled — default to true for all existing manager-required tests
// ---------------------------------------------------------------------------
const useManagersEnabledMock = jest.fn();
jest.mock("@/hooks/useManagersEnabled", () => ({
  useManagersEnabled: (...args: unknown[]) => useManagersEnabledMock(...args),
}));

global.fetch = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  useManagersEnabledMock.mockReturnValue(true);
  localStorage.setItem("auth_token", "test-token");
});

describe("ProgramPlanForm", () => {
  describe("HOURS_BASED modality (default)", () => {
    it("should render hours input for HOURS_BASED", () => {
      render(<ProgramPlanForm programId="prog-1" />);

      expect(screen.getByLabelText("Name")).toBeInTheDocument();
      expect(screen.getByLabelText("Cost (COP)")).toBeInTheDocument();
      expect(screen.getByLabelText("Hours")).toBeInTheDocument();
      // Manager select visible when managersEnabled = true
      expect(screen.getByLabelText("Manager")).toBeInTheDocument();
      expect(screen.queryByText(/schedule entries/i)).not.toBeInTheDocument();
    });

    it("should show modality select in create mode", () => {
      render(<ProgramPlanForm programId="prog-1" />);

      const modalitySelect = screen.getByLabelText(/modality/i);
      expect(modalitySelect).toBeInTheDocument();
      expect(modalitySelect).not.toBeDisabled();
    });

    it("should submit HOURS_BASED plan when a manager is selected", async () => {
      const { useManagers } = jest.requireMock("@/hooks/useManagers");
      useManagers.mockReturnValue({
        managers: [
          {
            id: "33333333-3333-3333-3333-333333333333",
            firstName: "Alice",
            lastName: "Doe",
            identityDocumentType: "CC",
            identityNumber: "123",
          },
        ],
        loading: false,
        error: null,
        refetch: jest.fn(),
      });

      const user = userEvent.setup();
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "new-plan" }),
      });

      render(<ProgramPlanForm programId="prog-1" tenantId="tenant-1" />);

      await user.type(screen.getByLabelText("Name"), "4 Hours");
      await user.clear(screen.getByLabelText("Cost (COP)"));
      await user.type(screen.getByLabelText("Cost (COP)"), "90000");
      await user.clear(screen.getByLabelText("Hours"));
      await user.type(screen.getByLabelText("Hours"), "4");
      await user.selectOptions(
        screen.getByLabelText("Manager"),
        "33333333-3333-3333-3333-333333333333"
      );

      await user.click(screen.getByText("Create Plan"));

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith(
          expect.stringContaining("/programs/prog-1/plans"),
          expect.objectContaining({ method: "POST" })
        );
      });
    });

    it("should validate positive hours", async () => {
      render(<ProgramPlanForm programId="prog-1" />);

      fireEvent.change(screen.getByLabelText("Name"), {
        target: { value: "Test" },
      });
      fireEvent.change(screen.getByLabelText("Cost (COP)"), {
        target: { value: "100" },
      });
      fireEvent.change(screen.getByLabelText("Hours"), {
        target: { value: "0" },
      });
      fireEvent.submit(screen.getByText("Create Plan").closest("form")!);

      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          /hours must be a positive integer/i
        );
      });
    });

    it("should validate manager is required when managers are enabled", async () => {
      render(<ProgramPlanForm programId="prog-1" />);

      fireEvent.change(screen.getByLabelText("Name"), {
        target: { value: "Test" },
      });
      fireEvent.change(screen.getByLabelText("Cost (COP)"), {
        target: { value: "100" },
      });
      fireEvent.change(screen.getByLabelText("Hours"), {
        target: { value: "4" },
      });
      // Leave manager select empty (default placeholder = "")
      fireEvent.submit(screen.getByText("Create Plan").closest("form")!);

      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          /manager is required/i
        );
      });
    });
  });

  describe("CLASSES_PER_WEEK modality", () => {
    it("should render schedule builder when modality is changed to CLASSES_PER_WEEK", async () => {
      const user = userEvent.setup();
      render(<ProgramPlanForm programId="prog-1" />);

      await user.selectOptions(screen.getByLabelText(/modality/i), "CLASSES_PER_WEEK");

      expect(screen.getByText("Schedule Entries")).toBeInTheDocument();
      expect(screen.getByText(/\+ add entry/i)).toBeInTheDocument();
      expect(screen.queryByLabelText("Hours")).not.toBeInTheDocument();
    });

    it("should add and remove schedule entries", async () => {
      const user = userEvent.setup();
      render(<ProgramPlanForm programId="prog-1" />);

      await user.selectOptions(screen.getByLabelText(/modality/i), "CLASSES_PER_WEEK");

      await user.click(screen.getByText(/\+ add entry/i));
      expect(screen.getAllByLabelText(/day of week/i)).toHaveLength(1);

      await user.click(screen.getByText(/\+ add entry/i));
      expect(screen.getAllByLabelText(/day of week/i)).toHaveLength(2);

      await user.click(screen.getAllByText("Remove")[0]);
      expect(screen.getAllByLabelText(/day of week/i)).toHaveLength(1);
    });

    it("should validate at least one schedule entry", async () => {
      // Disable managers so we don't hit manager-required validation before reaching
      // the schedule check (manager validation precedes schedule in handleSubmit).
      useManagersEnabledMock.mockReturnValue(false);

      const user = userEvent.setup();
      render(<ProgramPlanForm programId="prog-1" />);

      await user.selectOptions(screen.getByLabelText(/modality/i), "CLASSES_PER_WEEK");

      await user.type(screen.getByLabelText("Name"), "Test Plan");
      await user.clear(screen.getByLabelText("Cost (COP)"));
      await user.type(screen.getByLabelText("Cost (COP)"), "120000");

      await user.click(screen.getByText("Create Plan"));

      await waitFor(() => {
        expect(screen.getByRole("alert")).toHaveTextContent(
          /at least one schedule entry/i
        );
      });
    });
  });

  describe("Edit mode", () => {
    const existingPlan = {
      id: "plan-1",
      programId: "prog-1",
      tenantId: "tenant-1",
      name: "4 Hours",
      modality: "HOURS_BASED" as const,
      cost: 90000,
      hours: 4,
      managerId: "33333333-3333-3333-3333-333333333333",
      scheduleEntries: [],
      status: "ACTIVE" as const,
      createdAt: "2024-01-01T00:00:00Z",
      createdBy: "user-1",
      updatedAt: null,
      updatedBy: null,
    };

    it("should prefill form fields in edit mode", () => {
      const { useManagers } = jest.requireMock("@/hooks/useManagers");
      useManagers.mockReturnValue({
        managers: [
          {
            id: "33333333-3333-3333-3333-333333333333",
            firstName: "Alice",
            lastName: "Doe",
            identityDocumentType: "CC",
            identityNumber: "123",
          },
        ],
        loading: false,
        error: null,
        refetch: jest.fn(),
      });

      render(
        <ProgramPlanForm
          programId="prog-1"
          tenantId="tenant-1"
          plan={existingPlan}
        />
      );

      expect(screen.getByLabelText("Name")).toHaveValue("4 Hours");
      expect(screen.getByLabelText("Cost (COP)")).toHaveValue(90000);
      expect(screen.getByLabelText("Hours")).toHaveValue(4);
      // Manager select should have the pre-filled manager ID as its value
      expect(screen.getByLabelText("Manager")).toHaveValue(
        "33333333-3333-3333-3333-333333333333"
      );
      expect(screen.getByText("Update Plan")).toBeInTheDocument();
    });

    it("should disable modality in edit mode", () => {
      render(
        <ProgramPlanForm
          programId="prog-1"
          plan={existingPlan}
        />
      );

      const modalityInput = screen.getByLabelText(/modality/i);
      expect(modalityInput).toBeDisabled();
      expect(
        screen.getByText("Modality cannot be changed after creation.")
      ).toBeInTheDocument();
    });

    it("should submit via PUT in edit mode when manager is selected", async () => {
      const { useManagers } = jest.requireMock("@/hooks/useManagers");
      useManagers.mockReturnValue({
        managers: [
          {
            id: "33333333-3333-3333-3333-333333333333",
            firstName: "Alice",
            lastName: "Doe",
            identityDocumentType: "CC",
            identityNumber: "123",
          },
        ],
        loading: false,
        error: null,
        refetch: jest.fn(),
      });

      const user = userEvent.setup();
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "plan-1" }),
      });

      render(
        <ProgramPlanForm
          programId="prog-1"
          tenantId="tenant-1"
          plan={existingPlan}
        />
      );

      await user.click(screen.getByText("Update Plan"));

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith(
          expect.stringContaining("/programs/prog-1/plans/plan-1"),
          expect.objectContaining({ method: "PUT" })
        );
      });
    });
  });

  it("should navigate back on cancel", async () => {
    const user = userEvent.setup();
    render(<ProgramPlanForm programId="prog-1" />);

    await user.click(screen.getByText("Cancel"));

    expect(mockPush).toHaveBeenCalledWith("/programs/prog-1");
  });
});
