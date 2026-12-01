import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/lib/supabase/service", () => ({
  createSupabaseServiceClient: () => ({
    rpc: mocks.rpc,
    storage: { from: () => ({ remove: mocks.remove }) },
  }),
}));

import { POST } from "../../src/app/api/cron/company-lifecycle/route";

const companyId = "a5866bdd-2990-49a7-af00-e1e2d29aee24";
const leaseToken = "431d80bd-f9c6-40c3-8da5-8e24cd473f06";

function request(secret = "c".repeat(32)) {
  return new Request("https://supplierdesk.example/api/cron/company-lifecycle", {
    method: "POST",
    headers: { "x-company-lifecycle-secret": secret },
  });
}

beforeEach(() => {
  vi.stubEnv("COMPANY_LIFECYCLE_CRON_SECRET", "c".repeat(32));
  mocks.rpc.mockImplementation((name: string) => {
    const responses: Record<string, { data: unknown; error: null }> = {
      process_company_lifecycle: { data: 2, error: null },
      claim_due_company_deletions: {
        data: [{ company_id: companyId, lease_token: leaseToken, object_paths: ["company/request/version.pdf"] }],
        error: null,
      },
      complete_company_deletion: { data: true, error: null },
    };
    return Promise.resolve(responses[name]);
  });
  mocks.remove.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("company lifecycle route", () => {
  it("reports an unconfigured worker secret", async () => {
    vi.stubEnv("COMPANY_LIFECYCLE_CRON_SECRET", "");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(mocks.rpc).not.toHaveBeenCalled();
    } finally {
      errorLog.mockRestore();
    }
  });

  it("rejects unauthorized worker requests", async () => {
    const response = await POST(request("wrong-secret"));
    expect(response.status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("reports lifecycle and deletion-claim database failures", async () => {
    mocks.rpc.mockImplementation((name: string) => Promise.resolve(name === "process_company_lifecycle"
      ? { data: null, error: { code: "database_error" } }
      : { data: [], error: null }));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect((await POST(request())).status).toBe(500);
      mocks.rpc.mockImplementation((name: string) => Promise.resolve(name === "claim_due_company_deletions"
        ? { data: null, error: { code: "database_error" } }
        : { data: 0, error: null }));
      expect((await POST(request())).status).toBe(500);
    } finally {
      errorLog.mockRestore();
    }
  });

  it("removes retained files before deleting the company records", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      companiesSuspended: 2,
      deletionsClaimed: 1,
      companiesDeleted: 1,
      deletionFailures: 0,
    });
    expect(mocks.remove).toHaveBeenCalledWith(["company/request/version.pdf"]);
    expect(mocks.rpc).toHaveBeenCalledWith("complete_company_deletion", {
      target_company: companyId,
      target_lease: leaseToken,
    });
  });

  it("keeps database records when storage cleanup fails", async () => {
    mocks.remove.mockResolvedValue({ error: { name: "StorageError" } });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(mocks.rpc).not.toHaveBeenCalledWith("complete_company_deletion", expect.anything());
    } finally {
      errorLog.mockRestore();
    }
  });

  it("handles empty deletion batches and failed completion leases", async () => {
    mocks.rpc.mockImplementation((name: string) => Promise.resolve(name === "claim_due_company_deletions"
      ? { data: [], error: null }
      : { data: 0, error: null }));
    const emptyResponse = await POST(request());
    expect(emptyResponse.status).toBe(200);
    await expect(emptyResponse.json()).resolves.toMatchObject({ deletionsClaimed: 0, companiesDeleted: 0 });

    mocks.rpc.mockImplementation((name: string) => Promise.resolve(name === "claim_due_company_deletions"
      ? {
        data: [{ company_id: companyId, lease_token: leaseToken, object_paths: [] }],
        error: null,
      }
      : name === "complete_company_deletion"
        ? { data: false, error: null }
        : { data: 0, error: null }));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toMatchObject({ deletionFailures: 1 });
    } finally {
      warning.mockRestore();
    }
  });
});
