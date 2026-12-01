import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createStripeClient,
  getPlanForStripePriceId,
  getStripePortalConfigurationId,
  getStripePriceId,
  getStripeWebhookSecret,
} from "../../src/lib/stripe/server";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Stripe server configuration", () => {
  it("creates a client and maps all configured monthly price IDs", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_key");
    vi.stubEnv("STRIPE_PRICE_STARTER", "price_starter");
    vi.stubEnv("STRIPE_PRICE_GROWTH", "price_growth");
    vi.stubEnv("STRIPE_PRICE_PRO", "price_pro");

    expect(createStripeClient()).toBeDefined();
    expect(getStripePriceId("starter")).toBe("price_starter");
    expect(getPlanForStripePriceId("price_growth")).toBe("growth");
    expect(getPlanForStripePriceId("unknown")).toBeNull();
  });

  it("rejects malformed or missing Stripe credentials and price IDs", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "bad-key");
    expect(() => createStripeClient()).toThrow();
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect(() => createStripeClient()).toThrow();
    vi.stubEnv("STRIPE_PRICE_STARTER", "not-a-price");
    expect(() => getStripePriceId("starter")).toThrow();
  });

  it("validates billing portal and webhook secrets", () => {
    vi.stubEnv("STRIPE_BILLING_PORTAL_CONFIGURATION_ID", "bpc_test");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", `whsec_${"w".repeat(32)}`);
    expect(getStripePortalConfigurationId()).toBe("bpc_test");
    expect(getStripeWebhookSecret()).toBe(`whsec_${"w".repeat(32)}`);
    vi.stubEnv("STRIPE_BILLING_PORTAL_CONFIGURATION_ID", "invalid");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "short");
    expect(() => getStripePortalConfigurationId()).toThrow();
    expect(() => getStripeWebhookSecret()).toThrow();
  });
});
