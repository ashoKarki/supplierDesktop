import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  constructEvent: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/lib/stripe/server", () => ({
  createStripeClient: () => ({ webhooks: { constructEvent: mocks.constructEvent } }),
  getStripeWebhookSecret: () => "whsec_" + "w".repeat(32),
  getPlanForStripePriceId: (priceId: string) => priceId === "price_growth" ? "growth" : null,
}));
vi.mock("@/lib/supabase/service", () => ({
  createSupabaseServiceClient: () => ({ rpc: mocks.rpc }),
}));

import { POST } from "../../src/app/api/stripe/webhook/route";

const companyId = "a5866bdd-2990-49a7-af00-e1e2d29aee24";
const stripeEvent = {
  id: "evt_supplierdesk_1",
  type: "customer.subscription.updated",
  created: 1_800_000_000,
  data: {
    object: {
      id: "sub_supplierdesk_1",
      status: "active",
      metadata: { company_id: companyId },
      customer: "cus_supplierdesk_1",
      cancel_at_period_end: false,
      items: {
        data: [{ price: { id: "price_growth" }, current_period_end: 1_800_086_400 }],
      },
    },
  },
};

function request(signature = "t=1,v1=valid") {
  return new Request("https://supplierdesk.example/api/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: "signed payload",
  });
}

beforeEach(() => {
  mocks.constructEvent.mockReturnValue(stripeEvent);
  mocks.rpc.mockResolvedValue({ data: "applied", error: null });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("Stripe webhook route", () => {
  it("requires a Stripe signature", async () => {
    const response = await POST(new Request("https://supplierdesk.example/api/stripe/webhook", { method: "POST" }));
    expect(response.status).toBe(400);
    expect(mocks.constructEvent).not.toHaveBeenCalled();
  });

  it("rejects invalid signatures without processing the event", async () => {
    mocks.constructEvent.mockImplementation(() => {
      throw new Error("signature mismatch");
    });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(400);
      expect(mocks.rpc).not.toHaveBeenCalled();
    } finally {
      warning.mockRestore();
    }
  });

  it("applies a verified company subscription with server-derived plan", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("apply_company_subscription_event", {
      event_id: "evt_supplierdesk_1",
      event_type: "customer.subscription.updated",
      event_created: 1_800_000_000,
      target_company: companyId,
      target_plan: "growth",
      subscription_id: "sub_supplierdesk_1",
      customer_id: "cus_supplierdesk_1",
      subscription_status: "active",
      period_end: new Date(1_800_086_400 * 1000).toISOString(),
      cancel_at_period_end: false,
    });
  });

  it("returns a retryable error when the database cannot apply the event", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "database_error" } });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(500);
      expect(mocks.rpc).toHaveBeenCalledOnce();
    } finally {
      errorLog.mockRestore();
    }
  });
});
