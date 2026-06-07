import { setManagersEnabled } from "../useTenants";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mockFetch(body: unknown, status = 200) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

afterEach(() => {
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// setManagersEnabled
// ---------------------------------------------------------------------------

describe("setManagersEnabled", () => {
  it("calls the right endpoint with PATCH + JSON body (enable)", async () => {
    mockFetch({ managersEnabled: true });

    await setManagersEnabled("my-league", true);

    expect(global.fetch).toHaveBeenCalledWith(
      "/api/tenants/my-league/managers-enabled",
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      })
    );
  });

  it("calls the right endpoint with PATCH + JSON body (disable)", async () => {
    mockFetch({ managersEnabled: false });

    await setManagersEnabled("my-league", false);

    expect(global.fetch).toHaveBeenCalledWith(
      "/api/tenants/my-league/managers-enabled",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ enabled: false }),
      })
    );
  });

  it("returns the response data on success", async () => {
    const responseBody = { managersEnabled: true };
    mockFetch(responseBody);

    const result = await setManagersEnabled("my-league", true);

    expect(result).toEqual(responseBody);
  });

  it("throws with blockers on 409", async () => {
    const blockers = { activeManagers: 2, plansWithManager: 3, pending: 1 };
    mockFetch({ message: "Conflict", blockers }, 409);

    await expect(setManagersEnabled("my-league", false)).rejects.toMatchObject({
      message: "Conflict",
      status: 409,
      blockers,
    });
  });

  it("throws with generic message on non-409 error", async () => {
    mockFetch({ message: "Internal server error" }, 500);

    await expect(setManagersEnabled("my-league", false)).rejects.toMatchObject({
      message: "Internal server error",
      status: 500,
    });
  });

  it("throws with fallback message when response has no message", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.reject(new Error("not json")),
    } as unknown as Response);

    await expect(setManagersEnabled("my-league", false)).rejects.toMatchObject({
      message: "Request failed",
    });
  });
});
