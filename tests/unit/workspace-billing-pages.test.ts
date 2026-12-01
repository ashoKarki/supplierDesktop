import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => {
  type Usage = {
    plan: string;
    status: string;
    supplier_count: number;
    supplier_limit: number;
    member_count: number;
    member_limit: number;
    storage_used_bytes: number;
    storage_limit_bytes: number;
    trial_ends_at: string | null;
    grace_until: string | null;
    cancel_at_period_end: boolean;
    current_period_end: string | null;
  };
  return {
    roleFor: vi.fn(),
    from: vi.fn(),
    rpc: vi.fn(),
    notFound: vi.fn((): never => { throw new Error("NOT_FOUND"); }),
    redirect: vi.fn((path: string): never => { throw new Error(`REDIRECT ${path}`); }),
    company: {
      data: { id: "d9aa6857-7de8-4771-8c82-aa114a916431", name: "Manufacturer" } as null | { id: string; name: string },
      error: null as null | { code: string },
    },
    billing: {
      data: null as null | { status: string; stripe_customer_id: string | null; stripe_subscription_id: string | null },
      error: null as null | { code: string },
    },
    usage: {
      data: [{
        plan: "growth",
        status: "trialing",
        supplier_count: 2,
        supplier_limit: 100,
        member_count: 1,
        member_limit: 10,
        storage_used_bytes: 0,
        storage_limit_bytes: 25 * 1024 ** 3,
        trial_ends_at: "2027-01-01T00:00:00Z",
        grace_until: null,
        cancel_at_period_end: false,
        current_period_end: null,
      }] as Usage[],
      error: null as null | { code: string },
    },
  };
});

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: vi.fn().mockResolvedValue(undefined) };
});
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@/lib/supabase/require-user", () => ({ requireUser: () => ({ id: "user-id" }) }));
vi.mock("@/lib/supabase/suppliers", () => ({ supplierRepository: () => ({ roleFor: mocks.roleFor }) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({
    from: (table: string) => {
      mocks.from(table);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve(mocks.company),
          }),
        }),
      };
    },
    rpc: (name: string) => {
      mocks.rpc(name);
      return Promise.resolve(mocks.usage);
    },
  }),
}));
vi.mock("@/lib/supabase/service", () => ({
  createSupabaseServiceClient: () => ({
    from: (table: string) => {
      mocks.from(table);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve(mocks.billing),
          }),
        }),
      };
    },
  }),
}));
vi.mock("@/app/billing/[companyId]/actions", () => ({
  beginCompanyCheckout: vi.fn(),
  openCompanyBillingPortal: vi.fn(),
}));

import CompanyBilling from "../../src/app/billing/[companyId]/page";
import SuspendedWorkspace from "../../src/app/workspace-suspended/[companyId]/page";
import CompanyWorkspaceLayout from "../../src/app/workspace/[companyId]/layout";

const companyId = "d9aa6857-7de8-4771-8c82-aa114a916431";
const billingProps = (search: { error?: string; billing?: string } = {}) => ({
  params: Promise.resolve({ companyId }),
  searchParams: Promise.resolve(search),
});
const workspaceProps = { params: Promise.resolve({ companyId }) };

function currentUsage() {
  const usage = mocks.usage.data[0];
  if (!usage) throw new Error("Missing usage fixture");
  return usage;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.roleFor.mockResolvedValue("owner");
  mocks.company = { data: { id: companyId, name: "Manufacturer" }, error: null };
  mocks.billing = { data: null, error: null };
  mocks.usage = {
    data: [{
      plan: "growth",
      status: "trialing",
      supplier_count: 2,
      supplier_limit: 100,
      member_count: 1,
      member_limit: 10,
      storage_used_bytes: 0,
      storage_limit_bytes: 25 * 1024 ** 3,
      trial_ends_at: "2027-01-01T00:00:00Z",
      grace_until: null,
      cancel_at_period_end: false,
      current_period_end: null,
    }],
    error: null,
  };
});

describe("company billing and suspension pages", () => {
  it("shows company plan choices, trial, and feedback states to billing managers", async () => {
    const markup = renderToStaticMarkup(await CompanyBilling(billingProps({
      error: "unknown",
      billing: "success",
    })));
    expect(markup).toContain("Growth plan · 2 of 100 suppliers");
    expect(markup).toContain("Trial ends");
    expect(markup).toContain("Checkout completed");
    expect(markup).toContain("Billing could not be updated");
    expect(markup).toContain("Starter");
    expect(markup).toContain("Growth");
    expect(markup).toContain("Pro");
  });

  it("shows suspended recovery and billing notices without hiding plan choices", async () => {
    mocks.usage.data[0] = {
      ...currentUsage(),
      status: "suspended",
      grace_until: "2026-03-01T00:00:00Z",
      cancel_at_period_end: true,
      current_period_end: "2026-04-01T00:00:00Z",
    };
    mocks.billing = {
      data: { status: "canceled", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
      error: null,
    };
    const markup = renderToStaticMarkup(await CompanyBilling(billingProps({ billing: "cancelled" })));
    expect(markup).toContain("Workspace access is suspended");
    expect(markup).toContain("Payment is past due");
    expect(markup).toContain("Subscription ends");
    expect(markup).toContain("Checkout was cancelled");
    expect(markup).toContain("Manage payment method or cancellation");
    expect(markup).toContain("Reactivate Starter");
  });

  it("hides plan choices while a subscription is active", async () => {
    mocks.usage.data[0] = { ...currentUsage(), status: "active", trial_ends_at: null };
    mocks.billing = {
      data: { status: "active", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
      error: null,
    };
    const markup = renderToStaticMarkup(await CompanyBilling(billingProps()));
    expect(markup).toContain("Manage payment method or cancellation");
    expect(markup).not.toContain("Choose a monthly plan");
  });

  it("rejects malformed or unauthorized billing workspace requests", async () => {
    await expect(CompanyBilling({
      ...billingProps(),
      params: Promise.resolve({ companyId: "bad" }),
    })).rejects.toThrow("NOT_FOUND");
    mocks.roleFor.mockResolvedValue("viewer");
    await expect(CompanyBilling(billingProps())).rejects.toThrow("NOT_FOUND");
  });

  it("shows billing recovery only to authorized workspace roles", async () => {
    const markup = renderToStaticMarkup(await SuspendedWorkspace(workspaceProps));
    expect(markup).toContain("Review billing and restore access");
    mocks.roleFor.mockResolvedValue("viewer");
    const viewerMarkup = renderToStaticMarkup(await SuspendedWorkspace(workspaceProps));
    expect(viewerMarkup).toContain("Ask a company owner or administrator");
    await expect(SuspendedWorkspace({
      params: Promise.resolve({ companyId: "bad" }),
    })).rejects.toThrow("NOT_FOUND");
  });

  it("redirects suspended workspaces and propagates status lookup failures", async () => {
    mocks.usage.data[0] = { ...currentUsage(), status: "suspended" };
    await expect(CompanyWorkspaceLayout({ ...workspaceProps, children: "content" }))
      .rejects.toThrow(`REDIRECT /workspace-suspended/${companyId}`);
    mocks.usage.error = { code: "database_error" };
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(CompanyWorkspaceLayout({ ...workspaceProps, children: "content" }))
        .rejects.toThrow("Unable to verify workspace status");
    } finally {
      errorLog.mockRestore();
    }
  });
});
