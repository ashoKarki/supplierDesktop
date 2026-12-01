import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  roleFor: vi.fn(),
  rpc: vi.fn<(name: string, args?: Record<string, unknown>) => Promise<{
    data: unknown;
    error: { code: string } | null;
  }>>(),
  from: vi.fn(),
  checkoutCreate: vi.fn(),
  portalCreate: vi.fn(),
  redirect: vi.fn((path: string): never => { throw new Error(`REDIRECT ${path}`); }),
  billingResult: { data: { stripe_customer_id: "cus_1" } as null | { stripe_customer_id: string }, error: null as null | { code: string } },
  checkoutState: {
    data: { checkout_expires_at: "2027-01-01T00:00:00Z", checkout_trial_end: "2026-12-01T00:00:00Z" } as null | { checkout_expires_at: string | null; checkout_trial_end: string | null },
    error: null as null | { code: string },
  },
  claimResult: { data: "stored-checkout-key" as null | string, error: null as null | { code: string } },
  releaseResult: { data: null, error: null as null | { code: string } },
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/env", () => ({ getServerEnvironment: () => ({ SITE_URL: "https://supplierdesk.example" }) }));
vi.mock("@/lib/supabase/require-user", () => ({ requireUser: () => Promise.resolve({ id: "owner-id" }) }));
vi.mock("@/lib/supabase/suppliers", () => ({ supplierRepository: () => ({ roleFor: mocks.roleFor }) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({ rpc: mocks.rpc }),
}));
vi.mock("@/lib/supabase/service", () => ({
  createSupabaseServiceClient: () => ({
    from: (table: string) => {
      mocks.from(table);
      return {
        select: (columns: string) => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve(
              columns.includes("checkout_") ? mocks.checkoutState : mocks.billingResult,
            ),
            single: () => Promise.resolve(mocks.checkoutState),
          }),
        }),
      };
    },
  }),
}));
vi.mock("@/lib/stripe/server", () => ({
  createStripeClient: () => ({
    checkout: { sessions: { create: mocks.checkoutCreate } },
    billingPortal: { sessions: { create: mocks.portalCreate } },
  }),
  billingPlanSchema: { safeParse: (value: unknown) => ({
    success: value === "starter" || value === "growth" || value === "pro",
    data: value,
  }) },
  getStripePortalConfigurationId: () => "bpc_test",
  getStripePriceId: (plan: string) => `price_${plan}`,
}));

import {
  beginCompanyCheckout,
  openCompanyBillingPortal,
} from "../../src/app/billing/[companyId]/actions";

const companyId = "d9aa6857-7de8-4771-8c82-aa114a916431";

function form(values: Record<string, string>) {
  const result = new FormData();
  for (const [key, value] of Object.entries(values)) result.set(key, value);
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_key");
  mocks.roleFor.mockResolvedValue("owner");
  mocks.billingResult = { data: { stripe_customer_id: "cus_1" }, error: null };
  mocks.checkoutState = {
    data: { checkout_expires_at: "2027-01-01T00:00:00Z", checkout_trial_end: "2026-12-01T00:00:00Z" },
    error: null,
  };
  mocks.claimResult = { data: "stored-checkout-key", error: null };
  mocks.releaseResult = { data: null, error: null };
  mocks.rpc.mockImplementation((name: string) => Promise.resolve(
    name === "claim_company_checkout" ? mocks.claimResult : mocks.releaseResult,
  ));
  mocks.checkoutCreate.mockResolvedValue({ url: "https://checkout.stripe.com/session" });
  mocks.portalCreate.mockResolvedValue({ url: "https://billing.stripe.com/session" });
});

describe("company billing actions", () => {
  it("creates checkout with persisted idempotency, expiry, trial, and company metadata", async () => {
    await expect(beginCompanyCheckout(form({ companyId, plan: "growth" })))
      .rejects.toThrow("REDIRECT https://checkout.stripe.com/session");
    expect(mocks.rpc).toHaveBeenCalledWith("claim_company_checkout", expect.objectContaining({
      target_company: companyId,
      target_plan: "growth",
    }));
    expect(mocks.rpc.mock.calls[0]?.[1]?.idempotency_key).toMatch(/^supplierdesk-checkout-/);
    expect(mocks.checkoutCreate).toHaveBeenCalledWith(expect.objectContaining({
      mode: "subscription",
      line_items: [{ price: "price_growth", quantity: 1 }],
      client_reference_id: companyId,
      customer: "cus_1",
      metadata: { company_id: companyId, plan: "growth" },
      subscription_data: {
        metadata: { company_id: companyId, plan: "growth" },
        trial_end: Math.floor(new Date("2026-12-01T00:00:00Z").getTime() / 1000),
      },
      expires_at: Math.floor(new Date("2027-01-01T00:00:00Z").getTime() / 1000),
    }), { idempotencyKey: "stored-checkout-key" });
  });

  it("rejects malformed or unauthorized checkout requests", async () => {
    await expect(beginCompanyCheckout(form({ companyId: "bad", plan: "growth" })))
      .rejects.toThrow("REDIRECT /workspace");
    await expect(beginCompanyCheckout(form({ companyId, plan: "invalid" })))
      .rejects.toThrow("REDIRECT /workspace");
    mocks.roleFor.mockResolvedValue("viewer");
    await expect(beginCompanyCheckout(form({ companyId, plan: "growth" })))
      .rejects.toThrow("REDIRECT /workspace");
  });

  it.each([
    ["P1007", "checkout-pending"],
    ["P1008", "retention-expired"],
    ["XX000", "checkout-unavailable"],
  ])("maps checkout claim failure %s", async (code, expected) => {
    mocks.claimResult = { data: null, error: { code } };
    await expect(beginCompanyCheckout(form({ companyId, plan: "starter" })))
      .rejects.toThrow(`REDIRECT /billing/${companyId}?error=${expected}`);
    expect(mocks.checkoutCreate).not.toHaveBeenCalled();
  });

  it("surfaces billing lookup and missing checkout state failures", async () => {
    mocks.billingResult = { data: null, error: { code: "database_error" } };
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(beginCompanyCheckout(form({ companyId, plan: "starter" })))
        .rejects.toThrow("Unable to load company billing");
      mocks.billingResult = { data: null, error: null };
      mocks.checkoutState = { data: null, error: { code: "database_error" } };
      await expect(beginCompanyCheckout(form({ companyId, plan: "starter" })))
        .rejects.toThrow("Unable to load company checkout state");
      mocks.checkoutState = { data: { checkout_expires_at: null, checkout_trial_end: null }, error: null };
      await expect(beginCompanyCheckout(form({ companyId, plan: "starter" })))
        .rejects.toThrow("Unable to load company checkout state");
    } finally {
      errorLog.mockRestore();
    }
  });

  it("releases a claim for a definite Stripe rejection", async () => {
    const stripeError = new Stripe.errors.StripeInvalidRequestError();
    Object.defineProperty(stripeError, "statusCode", { value: 400 });
    mocks.checkoutCreate.mockRejectedValue(stripeError);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(beginCompanyCheckout(form({ companyId, plan: "starter" })))
        .rejects.toThrow(`REDIRECT /billing/${companyId}?error=checkout-unavailable`);
      expect(mocks.rpc).toHaveBeenCalledWith("release_company_checkout", {
        target_company: companyId,
        target_key: "stored-checkout-key",
      });
    } finally {
      errorLog.mockRestore();
    }
  });

  it("keeps claims for retryable failures and missing Stripe URLs", async () => {
    mocks.checkoutCreate.mockRejectedValue(new Error("network unavailable"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(beginCompanyCheckout(form({ companyId, plan: "starter" })))
        .rejects.toThrow(`REDIRECT /billing/${companyId}?error=checkout-unavailable`);
      expect(mocks.rpc).not.toHaveBeenCalledWith("release_company_checkout", expect.anything());
      mocks.checkoutCreate.mockResolvedValue({ url: null });
      await expect(beginCompanyCheckout(form({ companyId, plan: "starter" })))
        .rejects.toThrow(`REDIRECT /billing/${companyId}?error=checkout-unavailable`);
    } finally {
      errorLog.mockRestore();
    }
  });

  it("opens the billing portal for company managers", async () => {
    await expect(openCompanyBillingPortal(form({ companyId })))
      .rejects.toThrow("REDIRECT https://billing.stripe.com/session");
    expect(mocks.portalCreate).toHaveBeenCalledWith({
      customer: "cus_1",
      configuration: "bpc_test",
      return_url: `https://supplierdesk.example/billing/${companyId}`,
    });
  });

  it("reports missing portal customers and provider failures", async () => {
    mocks.billingResult = { data: null, error: null };
    await expect(openCompanyBillingPortal(form({ companyId })))
      .rejects.toThrow(`REDIRECT /billing/${companyId}?error=portal-unavailable`);
    mocks.billingResult = { data: { stripe_customer_id: "cus_1" }, error: null };
    mocks.portalCreate.mockRejectedValue(new Error("provider unavailable"));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(openCompanyBillingPortal(form({ companyId })))
        .rejects.toThrow(`REDIRECT /billing/${companyId}?error=portal-unavailable`);
    } finally {
      errorLog.mockRestore();
    }
  });
});
