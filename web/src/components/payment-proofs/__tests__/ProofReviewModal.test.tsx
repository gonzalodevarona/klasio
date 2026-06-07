import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProofReviewModal } from "../ProofReviewModal";
import type { ProofQueueItem } from "@/lib/types/paymentProof";

// ---------------------------------------------------------------------------
// next-intl — return the key as the translation so we can find labels
// ---------------------------------------------------------------------------
jest.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

// ---------------------------------------------------------------------------
// Modal — render children directly so we don't need dialog plumbing
// ---------------------------------------------------------------------------
jest.mock("@/components/ui", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// ---------------------------------------------------------------------------
// usePaymentProofs
// ---------------------------------------------------------------------------
const approveProofMock = jest.fn();
jest.mock("@/hooks/usePaymentProofs", () => ({
  usePaymentProofs: () => ({
    getDownloadUrl: jest.fn().mockResolvedValue("http://example.com/proof.jpg"),
    approveProof: approveProofMock,
    rejectProof: jest.fn().mockResolvedValue(undefined),
    loading: false,
  }),
}));

// ---------------------------------------------------------------------------
// useManagersEnabled
// ---------------------------------------------------------------------------
const useManagersEnabledMock = jest.fn();
jest.mock("@/hooks/useManagersEnabled", () => ({
  useManagersEnabled: () => useManagersEnabledMock(),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildProof(overrides: Partial<ProofQueueItem> = {}): ProofQueueItem {
  return {
    proofId: "proof-1",
    membershipId: "mem-1",
    studentName: "Ana García",
    studentIdentityDocumentType: "CC",
    studentIdentityNumber: "1234567890",
    planName: "Basic Plan",
    programName: "Kids",
    purchasedHours: 20,
    planCost: 150000,
    uploadedAt: "2026-06-01T10:00:00Z",
    contentType: "image/jpeg",
    ...overrides,
  };
}

function buildProps(overrides: Partial<React.ComponentProps<typeof ProofReviewModal>> = {}) {
  return {
    proof: buildProof(),
    onClose: jest.fn(),
    onDone: jest.fn(),
    ...overrides,
  };
}

afterEach(() => {
  jest.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ProofReviewModal — manager delegation gating", () => {
  it("hides the delegate-to-manager control when managers are disabled", () => {
    useManagersEnabledMock.mockReturnValue(false);

    render(<ProofReviewModal {...buildProps()} />);

    // The checkbox label key is "activateDirectlyLabel"; hint key is "activateDirectlyHint"
    expect(screen.queryByText("activateDirectlyLabel")).not.toBeInTheDocument();
    expect(screen.queryByText("activateDirectlyHint")).not.toBeInTheDocument();
    // The checkbox itself should not be present
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("forces activateDirectly=true in the approval payload when managers are disabled", async () => {
    useManagersEnabledMock.mockReturnValue(false);
    approveProofMock.mockResolvedValue(undefined);

    render(<ProofReviewModal {...buildProps()} />);

    // Wait for download URL to resolve so the approve button is enabled
    await waitFor(() => {
      expect(screen.queryByText("approveBtn")).toBeInTheDocument();
    });

    const approveBtn = screen.getByText("approveBtn");
    fireEvent.click(approveBtn);

    await waitFor(() => {
      expect(approveProofMock).toHaveBeenCalledWith("proof-1", true);
    });
  });

  it("shows the delegate-to-manager control when managers are enabled", () => {
    useManagersEnabledMock.mockReturnValue(true);

    render(<ProofReviewModal {...buildProps()} />);

    expect(screen.getByText("activateDirectlyLabel")).toBeInTheDocument();
    expect(screen.getByText("activateDirectlyHint")).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
  });
});
