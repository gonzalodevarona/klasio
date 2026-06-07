import { renderHook, waitFor } from "@testing-library/react";
import { useManagersEnabled } from "@/hooks/useManagersEnabled";

beforeEach(() => {
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.resetAllMocks();
});

test("returns flag from /api/me/tenant when false", async () => {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok: true,
    json: async () => ({ managersEnabled: false }),
  });
  const { result } = renderHook(() => useManagersEnabled());
  await waitFor(() => expect(result.current).toBe(false));
});

test("defaults to true on fetch failure", async () => {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false });
  const { result } = renderHook(() => useManagersEnabled());
  await waitFor(() => expect(result.current).toBe(true));
});

test("defaults to true when managersEnabled missing from response", async () => {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok: true,
    json: async () => ({ name: "Liga" }), // no managersEnabled field
  });
  const { result } = renderHook(() => useManagersEnabled());
  // stays true (initial/default)
  await waitFor(() => expect(result.current).toBe(true));
});
